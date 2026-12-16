# Deploy Thinker on Heroku

> **Template mantido pela comunidade, não testado no CI.** O único caminho oficial e testado é o Docker Compose ([`docker/`](https://github.com/patrickbrandao/thinker/tree/main/docker)). Repositório: [patrickbrandao/thinker](https://github.com/patrickbrandao/thinker) · [issues](https://github.com/patrickbrandao/thinker/issues).

This guide deploys Thinker to a Heroku Cedar container-stack app with one web dyno and a Heroku Postgres Essential-0 database.

## Prerequisites

- A Heroku account with billing enabled.
- Permission to create apps, add-ons, and config vars.
- A private S3-compatible bucket and credentials limited to that bucket's objects.

This stack creates paid resources. Heroku no longer provides free dynos or free Heroku Postgres plans.

## Deploy

Open the Heroku deploy link and choose an app name:

```text
https://www.heroku.com/deploy?template=https://github.com/patrickbrandao/thinker
```

Heroku dyno filesystems are ephemeral, so request recordings must use external object storage. Before deploying, create a private S3-compatible bucket and an access key that can read, write, and delete its objects.

When Heroku asks for configuration, enter the public URL for the app name you chose:

```text
https://<your-app-name>.herokuapp.com
```

Also provide the recording bucket values:

- `THINKER_RECORDING_S3_BUCKET`: private bucket name.
- `THINKER_RECORDING_S3_ENDPOINT`: custom endpoint, or blank for AWS S3.
- `THINKER_RECORDING_S3_REGION`: signing region, such as `us-east-1`.
- `THINKER_RECORDING_S3_ACCESS_KEY_ID`: limited access key.
- `THINKER_RECORDING_S3_SECRET_ACCESS_KEY`: matching secret key.

Heroku generates the session and encryption secrets, provisions Postgres as `DATABASE_URL`, builds `Dockerfile.heroku`, and starts the web dyno.

## What Gets Provisioned

- Heroku app on the `container` stack.
- One `basic` web dyno.
- Heroku Postgres `essential-0`.
- Runtime config for Thinker self-hosting, Postgres TLS, and conservative connection pools.
- Durable S3-compatible storage configuration for request recordings.

## Open Thinker

Open the deployed app and create the first admin account. Fresh installs redirect to `/setup`, which requires the one-time setup token printed in the Heroku logs (`heroku logs --tail -a <app-name>`) — or set `THINKER_SETUP_TOKEN` (16+ characters) via `heroku config:set` beforehand (see [Primeiro acesso](../../docs/usuario/instalacao-docker.md#primeiro-acesso-o-token-de-setup)).

Check health:

```bash
curl -fsS https://<your-app-name>.herokuapp.com/api/v1/health
```

View logs:

```bash
heroku logs --tail -a <your-app-name>
```

## Tearing it down

Destroy the app when testing is done to stop billing:

```bash
heroku apps:destroy -a <your-app-name>
```

The external recording bucket is not part of the Heroku app. Keep it for recovery, or export and delete it separately when it is no longer needed.

## Notes

- Heroku sets `PORT` automatically, so the template does not pin a port.
- `PGSSLMODE=no-verify` enables TLS for Heroku Postgres without editing the managed `DATABASE_URL`.
- `DB_POOL_MAX=8` and `AUTH_DB_POOL_MAX=4` leave headroom under the Essential-0 connection limit. Increase them only after moving to a larger Postgres plan.
- Do not store recordings on the dyno filesystem; Heroku discards it whenever a dyno stops or restarts.

Relevant Heroku docs:

- [Deploy to Heroku Button](https://devcenter.heroku.com/articles/heroku-button)
- [app.json schema](https://devcenter.heroku.com/articles/app-json-schema)
- [Building Docker Images with heroku.yml](https://devcenter.heroku.com/articles/build-docker-images-heroku-yml)
- [Using Amazon S3 from Heroku](https://devcenter.heroku.com/articles/s3)
