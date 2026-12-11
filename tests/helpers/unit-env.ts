// Unit tests never touch the network or database; provide inert, valid config.
process.env.PUBLIC_SERVER_URL = 'https://cms.test'
process.env.PAYLOAD_SECRET = 'unit-test-secret-unit-test-secret-0000'
process.env.DATABASE_URL = 'postgres://unit:unit@127.0.0.1:1/unit'
process.env.CLERK_PUBLISHABLE_KEY = 'pk_live_Y2xlcmsuY21zLnRlc3Qk'
process.env.CLERK_SECRET_KEY = 'sk_live_unit_test'
process.env.CLERK_ALLOWED_USER_IDS = 'user_allowed'
process.env.CMS_API_SECRETS = 'unit-read-secret-0123456789abcdef0123456789'
