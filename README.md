# FitnessTrackr

FitnessTrackr brings Fitbit data via Google Health, Apple Health data via Open Wearables, and your nutrition, workouts and body measurements into one mobile-friendly app. It is free, open source and self-hostable. The optional ChatGPT connector can log meals and review your data with your permission.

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
- **Apple Health / Health Connect** syncs through the Open Wearables companion app. See [Open Wearables setup](#open-wearables-setup).

### Open Wearables setup

Open Wearables runs separately from FitnessTrackr. If your FitnessTrackr instance already has it configured, start at step 3.

1. **Run Open Wearables.** Follow the [Open Wearables self-hosting guide](https://www.openwearables.io/self-hosted) and give its API an HTTPS URL that your phone and FitnessTrackr can reach.
2. **Connect it to FitnessTrackr.** In FitnessTrackr's `.env`, set `OPEN_WEARABLES_API_URL` to that API URL, `OPEN_WEARABLES_API_KEY` to a key from that instance, and `OPEN_WEARABLES_DEVELOPER_EMAIL` and `OPEN_WEARABLES_DEVELOPER_PASSWORD` to a dedicated developer account on it. Keep these values on the server and apply them with `docker compose up -d`.
3. **Pair your phone.** In FitnessTrackr, open **Settings → Connected Apps & Wearables → Garmin / Apple / Android**, then choose **Use Apple Health**. Follow the TestFlight link in the setup screen to install the Open Wearables beta on your iPhone. Tap **Get code**, then enter the displayed **Host URL** and pairing code in the phone app and tap **Connect**.
4. **Run the first sync.** Grant access to the Apple Health data you want to import. Select **Last 90 days** if available, tap **Sync Data** and wait for the upload to finish. Return to FitnessTrackr and tap the refresh arrows.

On Android, choose **Use Health Connect** in the same setup screen and follow the Android beta instructions.

## Contributing

Open an issue or pull request here. Maintainers review changes here and publish accepted changes through the same source export used for releases. [Contribution guide](CONTRIBUTING.md) · [Private vulnerability reporting](SECURITY.md)

FitnessTrackr is licensed under the [GNU AGPL v3](LICENSE).
