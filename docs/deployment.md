# Configuration and AWS runbook

## Environment

| Variable | Value |
|---|---|
| APP_ENV | development or testing uses DYNAMODB_ENDPOINT and dummy local signing values. staging and production use the AWS SDK credential chain and Secure cookies |
| DYNAMODB_ENDPOINT | http://127.0.0.1:8100 for native development. Compose uses http://db:8000. Omit on AWS |
| TABLE_NAME | Menus by default. Use different tables or AWS accounts per environment |
| TENANT | DEFAULT or a stable single deployment identifier without # |
| AWS_REGION | us-east-1 by default |
| REDIS_URL | optional redis://127.0.0.1:6381/0 locally. Use a private rediss:// endpoint with authentication on AWS or omit |
| JWT_SECRET | required independent random secret per environment, minimum 32 characters |
| ADMIN_USER, ADMIN_PASSWORD | initial bootstrap only. Default username admin. Password 8 to 256 characters or interactive input |
| ORIGIN | exact browser origin without trailing slash, required. Native http://127.0.0.1:5173, Compose http://127.0.0.1:8080 |
| MAX_DEPTH | 64 by default, range 1–100. Do not reduce below existing tree depth |

## AWS setup (operator runbook, untested on AWS)

Use an isolated staging account first. Install AWS CLI v2 and use an authenticated provisioning profile. Use the Python environment from README. Do this from a clean checkout without a development .env because the API reads dotenv defaults. The local Compose file explicitly targets DynamoDB Local.

1. Choose a region, HTTPS hostname, account and dedicated existing EC2 instance role. Use a private Linux Docker host behind a TLS load balancer with inbound app traffic restricted to that balancer. Give the provisioning principal CreateTable, DescribeTable, DescribeTimeToLive, UpdateTimeToLive, UpdateContinuousBackups and data-plane permissions on the chosen table. The operator attaching the policy needs iam:PutRolePolicy. Set these variables in PowerShell, replacing the example hostname and role.

```powershell
$env:AWS_PROFILE='staging'
$env:AWS_REGION='us-east-1'
$env:APP_ENV='staging'
$env:TABLE_NAME='MenusStaging'
$env:TENANT='DEFAULT'
$env:ORIGIN='https://menus.example.org'
$env:ADMIN_USER='admin'
$role='MenuAppStaging'
$account=aws sts get-caller-identity --query Account --output text
if ($LASTEXITCODE -ne 0) { throw 'Check AWS identity' }
$env:JWT_SECRET=python -c "import secrets;print(secrets.token_urlsafe(48))"
python -c "import boto3,os;boto3.client('secretsmanager',region_name=os.environ['AWS_REGION']).create_secret(Name='menus/staging/jwt',SecretString=os.environ['JWT_SECRET'])"
Set-Location backend
python -m app.auth
Set-Location ..
aws dynamodb update-continuous-backups --region $env:AWS_REGION --table-name $env:TABLE_NAME --point-in-time-recovery-specification PointInTimeRecoveryEnabled=true
$policy=(Get-Content -Raw infrastructure/runtime-policy.json).Replace('REGION',$env:AWS_REGION).Replace('ACCOUNT',$account).Replace('TABLE',$env:TABLE_NAME)
$policy | Set-Content -Encoding ascii "$env:TEMP/menu-runtime.json"
aws iam put-role-policy --role-name $role --policy-name MenuData --policy-document "file://$env:TEMP/menu-runtime.json"
```

2. Enter a fresh admin password at the bootstrap prompt. Store it in a password manager. Bootstrap creates an on-demand table with pk and sk strings and enables ttl. The [runtime policy](../infrastructure/runtime-policy.json) grants only table operations. DynamoDB checks the underlying operations in [transaction authorization](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/transaction-apis-iam.html). Verify [point-in-time recovery](https://docs.aws.amazon.com/cli/latest/reference/dynamodb/update-continuous-backups.html). Allow the deployment identity secretsmanager:CreateSecret for provisioning and secretsmanager:GetSecretValue for delivery on that secret, with KMS permissions if a customer key is used.

3. On the private host, build from the same reviewed source. Attach the instance profile for Boto3 and configure IMDSv2 for container access. Supply a protected runtime file /etc/menu.env with APP_ENV, AWS_REGION, TABLE_NAME, TENANT, ORIGIN and optional REDIS_URL as above. Inject the exact JWT_SECRET from Secrets Manager through the deployment identity. Exclude AWS_PROFILE, long-lived keys, bootstrap password and local endpoint. For example in a protected Linux deployment shell with CLI access to the secret, use the following commands.

```sh
set -eu
umask 077
export JWT_SECRET="$(aws secretsmanager get-secret-value --region us-east-1 --secret-id menus/staging/jwt --query SecretString --output text)"
docker network create menu-net
docker build -t menu-api:1 backend
docker build -t menu-web:1 frontend
docker run -d --name api --network menu-net --restart unless-stopped --env-file /etc/menu.env -e JWT_SECRET menu-api:1
unset JWT_SECRET
docker run -d --name web --network menu-net --restart unless-stopped -p 8080:80 menu-web:1
curl -fsS http://localhost:8080/api/v1/public/tree
```

4. Route HTTPS to web port 8080. Set health checks to /api/v1/public/tree and allow SSE streaming. Restrict direct port access. Test sign-in, RBAC, publishing, restore, backup recovery and concurrent edits in staging. This is a single-host example. Before production, add redundancy, monitoring, request limits, trusted proxy configuration, backup drills and load tests. Repeat in a separate account with APP_ENV=production, Menus, a new secret and a production HTTPS origin. Do not promote staging credentials or data.
