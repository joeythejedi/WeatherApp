const express = require('express');
const cors = require('cors');
const fetch = require('node-fetch');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

// Config
const CONFIG = {
    OPENWEATHER_API_KEY: '8d2c463d2e1b9f28ee20ee8ebc2686e0',
    OPENWEATHER_BASE_URL: 'https://api.openweathermap.org'
};

// Middleware
app.use(cors());
app.use(express.json());

// Serve static frontend files from parent directory
app.use(express.static(path.join(__dirname, '..')));

// In-memory storage for trips (replace with database later)
let trips = [];

// Health check endpoint
app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Get weather for a trip
app.post('/api/weather', async (req, res) => {
    try {
        const { trip } = req.body;
        
        if (!trip || !trip.cities || trip.cities.length === 0) {
            return res.status(400).json({ error: 'No cities provided in trip' });
        }

        const weatherPromises = trip.cities.map(city => 
            fetchWeatherForCity(city.name, city.startDate, city.days)
        );
        
        const weatherData = await Promise.all(weatherPromises);
        res.json(weatherData);
    } catch (error) {
        console.error('Error fetching weather:', error);
        res.status(500).json({ error: 'Failed to fetch weather data' });
    }
});

// Save a trip
app.post('/api/trips', (req, res) => {
    try {
        const { trip } = req.body;
        const tripId = Date.now().toString();
        const savedTrip = { id: tripId, ...trip, createdAt: new Date().toISOString() };
        trips.push(savedTrip);
        res.json({ success: true, trip: savedTrip });
    } catch (error) {
        console.error('Error saving trip:', error);
        res.status(500).json({ error: 'Failed to save trip' });
    }
});

// Get all trips
app.get('/api/trips', (req, res) => {
    res.json(trips);
});

// Get a specific trip
app.get('/api/trips/:id', (req, res) => {
    const trip = trips.find(t => t.id === req.params.id);
    if (!trip) {
        return res.status(404).json({ error: 'Trip not found' });
    }
    res.json(trip);
});

// Delete a trip
app.delete('/api/trips/:id', (req, res) => {
    const index = trips.findIndex(t => t.id === req.params.id);
    if (index === -1) {
        return res.status(404).json({ error: 'Trip not found' });
    }
    trips.splice(index, 1);
    res.json({ success: true });
});

// Fetch weather for a single city
async function fetchWeatherForCity(cityName, startDate, days) {
    // 1. Get coordinates from geocoding API
    const geoUrl = `${CONFIG.OPENWEATHER_BASE_URL}/geo/1.0/direct?q=${encodeURIComponent(cityName)}&limit=1&appid=${CONFIG.OPENWEATHER_API_KEY}`;
    const geoResp = await fetch(geoUrl);
    
    if (!geoResp.ok) {
        throw new Error(`Failed to fetch coordinates for ${cityName}`);
    }
    
    const geoData = await geoResp.json();
    if (!geoData[0]) {
        throw new Error(`No coordinates found for ${cityName}`);
    }
    
    const { lat, lon } = geoData[0];

    // 2. Fetch current weather (free API)
    const currentUrl = `${CONFIG.OPENWEATHER_BASE_URL}/data/2.5/weather?lat=${lat}&lon=${lon}&appid=${CONFIG.OPENWEATHER_API_KEY}&units=metric`;
    let currentWeather = null;
    
    try {
        const currentResp = await fetch(currentUrl);
        if (currentResp.ok) {
            const currentData = await currentResp.json();
            if (currentData.weather && currentData.weather[0]) {
                currentWeather = {
                    icon: currentData.weather[0].icon,
                    condition: currentData.weather[0].main,
                    temp: Math.round(currentData.main.temp)
                };
            }
        }
    } catch (e) {
        console.error('Error fetching current weather for', cityName, e);
    }

    // 3. Fetch 5-day forecast (free API - 3-hour intervals)
    const forecastUrl = `${CONFIG.OPENWEATHER_BASE_URL}/data/2.5/forecast?lat=${lat}&lon=${lon}&appid=${CONFIG.OPENWEATHER_API_KEY}&units=metric`;
    let dailyWeatherArray = [];
    const allForecasts = [];
    
    try {
        const forecastResp = await fetch(forecastUrl);
        if (forecastResp.ok) {
            const forecastData = await forecastResp.json();
            
            // Group forecast data by date
            const byDate = {};
            forecastData.list.forEach(item => {
                const date = item.dt_txt.split(' ')[0];
                if (!byDate[date]) {
                    byDate[date] = [];
                }
                byDate[date].push(item);
            });
            
            // Filter to only include dates within the trip range
            const tripStart = new Date(startDate);
            const tripEnd = new Date(startDate);
            tripEnd.setDate(tripEnd.getDate() + days);
            
            Object.entries(byDate).forEach(([date, items]) => {
                const dateObj = new Date(date);
                if (dateObj >= tripStart && dateObj < tripEnd) {
                    // Get representative data for the day (noon if available, or first item)
                    const noonItem = items.find(i => i.dt_txt.includes('12:00:00')) || items[0];
                    
                    dailyWeatherArray.push({
                        dt: noonItem.dt,
                        date: date,
                        icon: noonItem.weather[0].icon,
                        condition: noonItem.weather[0].main,
                        description: noonItem.weather[0].description,
                        temp: Math.round(noonItem.main.temp)
                    });
                    
                    // Create interval forecasts from 3-hour data
                    items.forEach(item => {
                        const hour = parseInt(item.dt_txt.split(' ')[1].split(':')[0]);
                        let interval;
                        if (hour >= 6 && hour < 12) interval = 'morning';
                        else if (hour >= 12 && hour < 18) interval = 'afternoon';
                        else if (hour >= 18 && hour < 22) interval = 'evening';
                        else interval = 'night';
                        
                        allForecasts.push({
                            date: date,
                            interval,
                            temp: Math.round(item.main.temp),
                            humidity: item.main.humidity,
                            cloud: item.clouds.all,
                            pressure: item.main.pressure,
                            wind: item.wind.speed
                        });
                    });
                }
            });
        }
    } catch (e) {
        console.error('Error fetching forecast for', cityName, e);
    }
    
    return {
        city: cityName,
        startDate,
        days,
        forecasts: allForecasts,
        currentWeather,
        dailyWeatherArray
    };
}

// Process weather data into usable format
function processWeatherData(cityName, data, date) {
    const intervals = ['morning', 'afternoon', 'evening', 'night'];
    const forecasts = intervals.map(interval => {
        const temp = data.temperature && data.temperature[interval] !== undefined ? data.temperature[interval] : null;
        const humidity = data.humidity && data.humidity[interval] !== undefined ? data.humidity[interval] : null;
        const cloud = data.cloud_cover && data.cloud_cover[interval] !== undefined ? data.cloud_cover[interval] : null;
        const pressure = data.pressure && data.pressure[interval] !== undefined ? data.pressure[interval] : null;
        const wind = data.wind && data.wind.max ? data.wind.max : null;
        
        if (temp === null && humidity === null && cloud === null && pressure === null) return null;
        
        return {
            date,
            interval,
            temp: temp !== null ? Math.round(temp - 273.15) : null,
            humidity,
            cloud,
            pressure,
            wind
        };
    }).filter(Boolean);
    
    return { city: cityName, forecasts };
}

// Start server
app.listen(PORT, () => {
    console.log(`Weather App Backend running on http://localhost:${PORT}`);
    console.log('Available endpoints:');
    console.log('  GET  /api/health     - Health check');
    console.log('  POST /api/weather    - Get weather for a trip');
    console.log('  GET  /api/trips      - Get all saved trips');
    console.log('  POST /api/trips      - Save a trip');
    console.log('  GET  /api/trips/:id  - Get a specific trip');
    console.log('  DELETE /api/trips/:id - Delete a trip');
});
