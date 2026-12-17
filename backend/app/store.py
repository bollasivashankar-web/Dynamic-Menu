import os
import time
import uuid
from datetime import UTC, datetime

import boto3
from boto3.dynamodb.types import TypeDeserializer, TypeSerializer
from dotenv import load_dotenv
from fastapi import HTTPException

load_dotenv()
env = os.getenv("APP_ENV", "development")
if env not in ("development", "testing", "staging", "production"):
    raise RuntimeError("Unknown APP_ENV")
local = env in ("development", "testing")
endpoint = os.getenv("DYNAMODB_ENDPOINT") if local else None
if local and not endpoint:
    raise RuntimeError("Set local DynamoDB endpoint")
table = os.getenv("TABLE_NAME", "Menus")
tenant = os.getenv("TENANT", "DEFAULT")
if not tenant or "#" in tenant:
    raise RuntimeError("Invalid tenant")
db = boto3.client(
    "dynamodb",
    region_name=os.getenv("AWS_REGION", "us-east-1"),
    endpoint_url=endpoint,
    **(dict(aws_access_key_id="local", aws_secret_access_key="local") if local else {}),
)


def encode(data):
    return {k: TypeSerializer().serialize(v) for k, v in data.items()}


def decode(data):
    return {
        k: TypeDeserializer().deserialize(v)
        for k, v in data.items()
        if k not in ("pk", "sk")
    }


def key(p, s):
    return encode(dict(pk=tenant + "#" + p, sk=s))


def get(p, s):
    return decode(
        db.get_item(TableName=table, Key=key(p, s), ConsistentRead=True).get("Item", {})
    )


def put(p, s, data, new=False):
    try:
        db.put_item(
            TableName=table,
            Item=key(p, s) | encode(data),
            **({"ConditionExpression": "attribute_not_exists(pk)"} if new else {}),
        )
    except db.exceptions.ConditionalCheckFailedException:
        raise HTTPException(409, "Already exists")


def query(p, prefix="", limit=None, after=None):
    opts = dict(
        TableName=table,
        ConsistentRead=True,
        KeyConditionExpression="pk=:p AND begins_with(sk,:s)" if prefix else "pk=:p",
        ExpressionAttributeValues=encode(
            {":p": tenant + "#" + p} | ({":s": prefix} if prefix else {})
        ),
        ScanIndexForward=not bool(limit),
    )
    if after:
        opts["ExclusiveStartKey"] = key(p, after)
    out = []
    while True:
        if limit:
            opts["Limit"] = limit - len(out)
        result = db.query(**opts)
        out.extend(decode(x) for x in result["Items"])
        if not result.get("LastEvaluatedKey") or len(out) == limit:
            return out
        opts["ExclusiveStartKey"] = result["LastEvaluatedKey"]


def now():
    return datetime.now(UTC).isoformat()


def uid():
    return str(uuid.uuid4())


def setup():
    try:
        db.create_table(
            TableName=table,
            AttributeDefinitions=[
                dict(AttributeName=k, AttributeType="S") for k in ["pk", "sk"]
            ],
            KeySchema=[
                dict(AttributeName="pk", KeyType="HASH"),
                dict(AttributeName="sk", KeyType="RANGE"),
            ],
            BillingMode="PAY_PER_REQUEST",
        )
    except db.exceptions.ResourceInUseException:
        pass
    db.get_waiter("table_exists").wait(TableName=table, WaiterConfig={"Delay": 1})
    if (
        db.describe_time_to_live(TableName=table)["TimeToLiveDescription"][
            "TimeToLiveStatus"
        ]
        == "DISABLED"
    ):
        db.update_time_to_live(
            TableName=table,
            TimeToLiveSpecification=dict(Enabled=True, AttributeName="ttl"),
        )


def increment(p, s, ttl):
    return db.update_item(
        TableName=table,
        Key=key(p, s),
        UpdateExpression="SET #t=:t ADD hits :one",
        ExpressionAttributeNames={"#t": "ttl"},
        ExpressionAttributeValues=encode({":t": int(time.time()) + ttl, ":one": 1}),
        ReturnValues="UPDATED_NEW",
    )["Attributes"]["hits"]["N"]


def atomic(items):
    try:
        db.transact_write_items(TransactItems=items)
    except db.exceptions.TransactionCanceledException as e:
        if any(
            x.get("Code") in ("ConditionalCheckFailed", "TransactionConflict")
            for x in e.response.get("CancellationReasons", [])
        ):
            raise HTTPException(409, "Revision conflict. Reload and retry.")
        raise


def write(p, s, data, **options):
    return {"Put": dict(TableName=table, Item=key(p, s) | encode(data), **options)}


def stage(group, rows):
    snap = group + "#" + uid()
    pending = [
        {
            "PutRequest": {
                "Item": key(
                    snap,
                    "P#{}#{:010d}#{}".format(
                        r["parent_id"] or "", int(r["display_order"]), r["menu_id"]
                    ),
                )
                | encode(r)
            }
        }
        for r in rows
    ]
    for i in range(0, len(pending), 25):
        batch = {table: pending[i : i + 25]}
        for attempt in range(7):
            batch = db.batch_write_item(RequestItems=batch)["UnprocessedItems"]
            if not batch:
                break
            time.sleep(0.03 * 2**attempt)
        if batch:
            raise HTTPException(503, "Snapshot incomplete")
    return snap
