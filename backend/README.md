# Weather App Backend

Express.js backend for the Weather Planning App.

## Setup

1. Navigate to the backend folder:
   ```
   cd backend
   ```

2. Install dependencies:
   ```
   npm install
   ```

3. Start the server:
   ```
   npm start
   ```
   
   Or for development with auto-reload:
   ```
   npm run dev
   ```

The server will run on `http://localhost:3000`.

## Environment Variables

Set these variables in Render (or your local environment) before starting the backend:

- `OPENWEATHER_API_KEY`
- `WEATHERAPI_KEY`
- `TOMORROW_API_KEY`
- `VISUALCROSSING_KEY`
- `GEMINI_API_KEY`

## API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/health` | Health check |
| POST | `/api/weather` | Get weather data for a trip |
| GET | `/api/trips` | Get all saved trips |
| POST | `/api/trips` | Save a new trip |
| GET | `/api/trips/:id` | Get a specific trip |
| DELETE | `/api/trips/:id` | Delete a trip |

## Using the Backend with the Frontend

To use the backend, set `USE_BACKEND: true` in the frontend `app.js` CONFIG object.


