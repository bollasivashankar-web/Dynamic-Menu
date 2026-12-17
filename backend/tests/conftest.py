import os
import secrets

os.environ.update(
    APP_ENV="testing",
    DYNAMODB_ENDPOINT="http://127.0.0.1:8100",
    REDIS_URL="redis://127.0.0.1:6381/1",
    TABLE_NAME="TestMenus" + secrets.token_hex(5),
    ADMIN_PASSWORD=secrets.token_urlsafe(24),
    ADMIN_USER="admin",
    JWT_SECRET=secrets.token_urlsafe(48),
    ORIGIN="http://127.0.0.1:5173",
    TENANT="test",
)
