# FitnessTrackr

FitnessTrackr brings Fitbit / Google Health data, nutrition, workouts and body measurements into one mobile-friendly app. It is free, open source and self-hostable. The optional ChatGPT connector can log meals and review your data with your permission.

## Self-host with Docker Compose

Install Docker with Compose v2, then clone the source:

~~~sh
git clone https://github.com/varmi5/fitnesstrackr.git
cd fitnesstrackr
cp .env.example .env
~~~

In .env, set `POSTGRES_PASSWORD` and `BETTER_AUTH_SECRET` to separate values generated with `openssl rand -hex 32`. Set `SETUP_CODE` to a third value generated with `openssl rand -hex 24`. Keep the file and its values private.

Start the app and PostgreSQL:

~~~sh
docker compose up --build -d
~~~

Open [localhost:3000/setup](http://localhost:3000/setup) and use your setup code to create the owner account. Then clear `SETUP_CODE` in .env and run `docker compose up -d` again. The database stays in the Compose volume across restarts and updates.

The app listens on localhost by default. For access from another device or for production integrations, place it behind an HTTPS reverse proxy and set `BETTER_AUTH_URL` to your public HTTPS origin. If the proxy runs in a container, connect it to the app's Docker network.

### Update and back up

~~~sh
git pull --ff-only
docker compose up --build -d
~~~

Back up your database before updating. This example uses the default PostgreSQL user and database names:

~~~sh
docker compose exec -T postgres pg_dump -U fitness -d fitness > fitness-backup.sql
~~~

## Optional integrations

- **Google Health / Fitbit Air** uses OAuth to sync Fitbit metrics. Configure the Google OAuth fields in `.env.example` and register `/api/integrations/google/callback` at your instance's HTTPS origin.
- **ChatGPT** can log meals and read your fitness history with the scopes you grant. [Connector setup](docs/chatgpt-connector.md)
- **Hevy** supports workout CSV/JSON imports and optional OAuth. Configure the Hevy variables in `.env.example` if you use OAuth.
- **Open Wearables** can bring in Apple Health, Health Connect and other supported sources. [Apple Health setup](docs/apple-health-companion.md)

## Contributing

Open an issue or pull request here. Maintainers review changes here and publish accepted changes through the same source export used for releases. [Contribution guide](CONTRIBUTING.md) · [Private vulnerability reporting](SECURITY.md)

FitnessTrackr is licensed under the [GNU AGPL v3](LICENSE).
