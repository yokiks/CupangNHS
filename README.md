# Cupang National High School - Concern Management System

A modern, responsive web application for managing student concerns at Cupang National High School. Built with React, Tailwind CSS, and Node.js.

## Features

- 🎨 **Modern UI**: Beautiful, responsive design with Tailwind CSS
- 📱 **Mobile Responsive**: Works seamlessly on all devices
- 🔐 **Authentication**: Complete login, register, and password reset functionality
- 📊 **Dashboard**: Track and manage student concerns
- 👥 **Role-based Access**: Different views for students and guidance counselors
- 💾 **Database**: MySQL or MariaDB, with the schema managed by Knex migrations

## Tech Stack

### Frontend
- React 18
- React Router
- Tailwind CSS
- Supabase (`@supabase/supabase-js`)

### Backend
- Node.js
- Express
- MySQL or MariaDB (`mysql2` driver)
- Knex (queries and migrations)
- JWT Authentication
- bcryptjs

## Getting Started

### Prerequisites
- Node.js (v20.6 or higher; the end-to-end tests start the backend with `node --env-file`)
- npm
- MySQL or MariaDB (for local development, XAMPP's MariaDB works)

### Installation

1. **Install frontend dependencies:**
```bash
npm install
```

2. **Install backend dependencies:**
```bash
cd server
npm install
cd ..
```

3. **Create the database and settings:**

Create an empty database named `cupangnhs` (for example in phpMyAdmin, or with `CREATE DATABASE cupangnhs;`). Then copy `server/.env.example` to `server/.env` and fill in at least:

```
DB_HOST=localhost
DB_PORT=3306
DB_NAME=cupangnhs
DB_USER=root
DB_PASSWORD=
JWT_SECRET=a-long-random-value
```

You don't need to create tables. The backend runs the Knex migrations in `server/migrations/` every time it starts and creates or updates all tables.

4. **Start the development servers:**

```bash
npm run dev
```

The frontend talks to Supabase only (settings in `.env`, see `.env.example`). The old Express backend no longer serves the app; to run it on its own, use `npm --prefix server start`.

5. **Access the application:**
- Frontend: http://localhost:3000

## Project Structure

```
cupang-nhs/
├── src/
│   ├── components/      # Reusable components (Navbar, Footer, etc.)
│   ├── pages/           # Page components (Home, Login, Dashboard, etc.)
│   ├── context/           # React Context (AuthContext)
│   ├── App.jsx          # Main app component with routing
│   └── main.jsx         # Entry point
├── server/
│   ├── routes/          # API routes
│   ├── controllers/     # Request handling and business logic
│   ├── middleware/      # Auth and rate limiting
│   ├── services/        # Email and other services
│   ├── migrations/      # Knex migrations (database schema)
│   ├── seeds/           # Knex seed data
│   ├── db/knex.js       # Shared database connection
│   ├── knexfile.js      # Database connection settings
│   ├── app.js           # Express app
│   └── server.js        # Startup: runs migrations, then starts the API
├── images/              # Static images
└── package.json         # Frontend dependencies
```

## Database Schema

The schema is defined by the Knex migrations in `server/migrations/`. They are the source of truth; there are 44 tables. The main ones:

- `users`: student and guidance counselor accounts
- `school_years`, `student_records`, `enrollment_validation_history`, `revalidation_requests`: enrollment and annual revalidation
- `concerns`: student concerns, with related `concern_*` tables for assessments, interventions, referrals, follow-ups, messages, attachments, status history, closure and archive
- `urgent_alerts`: alerts created by immediate-risk answers
- `notifications`: in-app notifications
- `password_resets`: password reset tokens
- `audit_events`: audit trail

To change the schema, add a new migration (`npm --prefix server run migrate:make <name>`) instead of editing an existing one.

## API Endpoints

### Authentication
- `POST /api/auth/register` - Register new user
- `POST /api/auth/login` - Login user
- `GET /api/auth/me` - Get current user
- `POST /api/auth/forgot-password` - Request password reset
- `POST /api/auth/reset-password` - Reset password with token

### Concerns
- `GET /api/concerns` - Get all concerns (filtered by role)
- `POST /api/concerns` - Create new concern
- `PATCH /api/concerns/:id` - Update concern status (guidance counselor only)
- `DELETE /api/concerns/:id` - Delete concern

## User Roles

### Student
- Register and login
- Submit concerns
- View own concerns
- Track concern status

### Admin (Guidance Counselor)
- Login
- View all concerns
- Update concern status
- Delete concerns

## Environment Variables

The backend reads `server/.env`. Copy `server/.env.example`, which lists every setting. The main ones:

```
PORT=5000
DB_HOST=localhost
DB_PORT=3306
DB_NAME=cupangnhs
DB_USER=root
DB_PASSWORD=
JWT_SECRET=a-long-random-value
```

Tests use a separate `cupangnhs_test` database configured in `server/.env.test`. Backend tests empty that database each run.

## Building for Production

```bash
# Build frontend
npm run build

# The built files will be in the dist/ directory
```

## Notes

- The database must exist before the first start; the backend creates and updates the tables itself
- Default JWT secret is used for development - change it in production
- Password reset email functionality is stubbed - implement with a real email service for production

## License

© 2025 Cupang National High School. All Rights Reserved.

Developed by: BSIT

