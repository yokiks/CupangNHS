# Deployment Guide

> **Out of date.** This guide is for the old Express + MySQL backend in `server/`. Since 2026-12-08 the app runs on Supabase and is served by Cloudflare Workers; see "Deployment" in `README.md` and `supabase/README.md`. It is kept for reference.

How to host the Cupang NHS Student Concern system on one Linux server (for example an Ubuntu 22.04/24.04 VPS) for the pilot. The setup is:

```
Browser ──HTTPS──> nginx ──┬── /            built frontend (dist/)
                           ├── /api/*       Node.js backend on 127.0.0.1:5000
                           └── /uploads/*   Node.js backend (profile photos only)
                                    │
                                 MySQL / MariaDB
```

Because nginx serves the frontend and the API from the same domain, no `VITE_API_BASE_URL` is needed.

For the go-live checks, rollout order and rollback, follow `STUDENT_CONCERN_OPERATIONS_RUNBOOK.md`. This guide covers only the server setup.

## 1. Install the software

- Node.js 22 LTS and npm
- MySQL 8 or MariaDB 10.6+
- nginx
- pm2 (`sudo npm install -g pm2`), to keep the backend running
- certbot, for the HTTPS certificate

## 2. Create the database

Run in the MySQL console as an administrator. Choose your own strong password.

```sql
CREATE DATABASE cupangnhs CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'cupangnhs_app'@'localhost' IDENTIFIED BY '<strong-password>';
GRANT ALL PRIVILEGES ON cupangnhs.* TO 'cupangnhs_app'@'localhost';
FLUSH PRIVILEGES;
```

The app user needs to create and alter tables because the server runs migrations at startup. You only create the database; the tables are created by the migrations.

## 3. Get the code and install

```bash
sudo mkdir -p /srv/cupangnhs && sudo chown "$USER" /srv/cupangnhs
git clone <repository-url> /srv/cupangnhs
cd /srv/cupangnhs
npm ci
npm --prefix server ci --omit=dev
```

## 4. Configure the backend

```bash
cp server/.env.example server/.env
chmod 600 server/.env
```

Fill in every value in `server/.env`. Never commit this file. In particular:

| Setting | Value |
|---|---|
| `NODE_ENV` | `production` |
| `PORT` | `5000` (nginx forwards to it; do not open it in the firewall) |
| `CLIENT_ORIGIN`, `FRONTEND_URL` | Your real address, for example `https://concerns.cupangnhs.edu.ph`. Used for allowed origins and the links in emails. |
| `TRUST_PROXY` | `1` (one nginx in front). Without it every visitor shares one IP for the rate limits, and profile photo links are built as `http://`, which browsers block on an HTTPS page. |
| `DB_*` | The database and user from step 2 |
| `JWT_SECRET` | At least 32 random characters, for example from `openssl rand -base64 48`. The server refuses to start without it. |
| `GUIDANCE_ADMIN_*` | The counselor account created on first start. The password is required in production. |
| `GMAIL_*` | Gmail OAuth details for the guidance account. Without them, password reset and alert emails are not sent. |
| `FEATURE_STUDENT_CONCERN_INTAKE` | `false` until the pilot starts (see the runbook's rollout sequence) |

## 5. Build the frontend

Optional settings for the urgent-help box are read at build time:

```bash
cat > .env.production <<'EOF'
VITE_GUIDANCE_PHONE=<guidance office phone>
VITE_GUIDANCE_EMAIL=<guidance office email>
VITE_GUIDANCE_OFFICE_HOURS=Monday to Friday, 7:00 AM to 5:00 PM
EOF
npm run build
```

The result is in `dist/`. Rebuild after every update.

## 6. Start the backend with pm2

```bash
cd /srv/cupangnhs/server
pm2 start server.js --name cupangnhs
pm2 save
pm2 startup   # run the command it prints, so the app starts after a reboot
```

On startup the server runs the database migrations and creates the counselor account. Check it:

```bash
pm2 logs cupangnhs --lines 50
curl http://127.0.0.1:5000/api/readiness   # {"status":"ready","database":"ok",...}
```

Run only one backend instance: the login rate limiter keeps its counts in memory.

## 7. Configure nginx

`/etc/nginx/sites-available/cupangnhs`:

```nginx
server {
    listen 80;
    server_name concerns.cupangnhs.edu.ph;

    root /srv/cupangnhs/dist;
    index index.html;

    # Up to 10 attachments of 10 MB each per concern.
    client_max_body_size 110m;

    location /api/ {
        proxy_pass http://127.0.0.1:5000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location /uploads/ {
        proxy_pass http://127.0.0.1:5000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # React Router: send unknown paths to the app.
    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/cupangnhs /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d concerns.cupangnhs.edu.ph   # adds HTTPS and the redirect
```

Allow only ports 22, 80 and 443 in the firewall.

## 8. Uploads and backups

Student files are stored in `/srv/cupangnhs/server/uploads/`. They contain personal data:

- keep this folder on persistent storage, readable only by the app's user;
- back it up together with the database.

Back up the database daily with the `mysqldump` command in the runbook (section 2), store the backups encrypted and off the server, and **test one restore** on a separate database before go-live.

## 9. Check the deployment

1. `https://<your-domain>/api/readiness` returns `"status":"ready"`.
2. The home page loads over HTTPS and refreshing a page such as `/dashboard` does not give a 404.
3. The counselor can log in.
4. A test student can register, the counselor can approve them, and the student can submit a concern with an attachment.
5. Forgot password sends an email whose link opens your real domain.
6. Remove the test accounts and concerns before inviting real students.

## Updating

```bash
cd /srv/cupangnhs
git pull
npm ci && npm run build
npm --prefix server ci --omit=dev
pm2 restart cupangnhs   # runs any new migrations on startup
```

Back up the database before any update that includes new migrations.
