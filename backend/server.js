const express = require('express');
const cors = require('cors');
const fetch = require('node-fetch');
const path = require('path');
const { GoogleGenerativeAI } = require('@google/generative-ai');

const app = express();
const PORT = process.env.PORT || 3000;

const requiredEnvVars = [
    'OPENWEATHER_API_KEY',
    'WEATHERAPI_KEY',
    'TOMORROW_API_KEY',
    'VISUALCROSSING_KEY',
    'GEMINI_API_KEY'
];
const missingEnvVars = requiredEnvVars.filter((key) => !process.env[key]);
if (missingEnvVars.length > 0) {
    console.warn(`[Config] Missing environment variables: ${missingEnvVars.join(', ')}`);
}

// Config
const CONFIG = {
    OPENWEATHER_API_KEY: process.env.OPENWEATHER_API_KEY,
    OPENWEATHER_BASE_URL: process.env.OPENWEATHER_BASE_URL,
    WEATHERAPI_KEY: process.env.WEATHERAPI_KEY,
    TOMORROW_API_KEY: process.env.TOMORROW_API_KEY,
    VISUALCROSSING_KEY: process.env.VISUALCROSSING_KEY,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    TOTAL_SOURCES: 5 // OpenWeather, Open-Meteo, WeatherAPI, Tomorrow.io, VisualCrossing
};

// Middleware
app.use(cors());
app.use(express.json());

// Serve static frontend files from parent directory
app.use(express.static(path.join(__dirname, '..')));

// In-memory storage for trips (replace with database later)
let trips = [];

// Gemini client — initialised once at startup, not on every request
const genAI = CONFIG.GEMINI_API_KEY ? new GoogleGenerativeAI(CONFIG.GEMINI_API_KEY) : null;

// Health check endpoint
app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Validate a city name (check if geocoding returns results)
app.get('/api/validate-city', async (req, res) => {
    try {
        const { name } = req.query;
        if (!name) {
            return res.status(400).json({ valid: false, error: 'No city name provided' });
        }
        const geoUrl = `${CONFIG.OPENWEATHER_BASE_URL}/geo/1.0/direct?q=${encodeURIComponent(name)}&limit=1&appid=${CONFIG.OPENWEATHER_API_KEY}`;
        const geoResp = await fetch(geoUrl);
        if (!geoResp.ok) {
            return res.status(500).json({ valid: false, error: 'Geocoding service error' });
        }
        const geoData = await geoResp.json();
        if (!geoData || geoData.length === 0) {
            return res.json({ valid: false });
        }
        return res.json({ valid: true, name: geoData[0].name, country: geoData[0].country });
    } catch (error) {
        console.error('Error validating city:', error);
        res.status(500).json({ valid: false, error: 'Validation failed' });
    }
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

// Fetch weather for a single city (from MULTIPLE APIs for confidence)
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

    // Fetch from ALL APIs in parallel
    console.log(`\n========== Fetching weather for ${cityName} (${lat}, ${lon}) ==========`);
    const [
        openWeatherResult,
        openMeteoResult,
        weatherApiResult,
        tomorrowResult,
        visualCrossingResult
    ] = await Promise.allSettled([
        fetchFromOpenWeather(lat, lon, startDate, days),
        fetchFromOpenMeteo(lat, lon, startDate, days),
        fetchFromWeatherApi(cityName, startDate, days),
        fetchFromTomorrowIo(lat, lon, startDate, days),
        fetchFromVisualCrossing(cityName, startDate, days)
    ]);

    const owData = openWeatherResult.status === 'fulfilled' ? openWeatherResult.value : null;
    const omData = openMeteoResult.status === 'fulfilled' ? openMeteoResult.value : null;
    const waData = weatherApiResult.status === 'fulfilled' ? weatherApiResult.value : null;
    const tmData = tomorrowResult.status === 'fulfilled' ? tomorrowResult.value : null;
    const vcData = visualCrossingResult.status === 'fulfilled' ? visualCrossingResult.value : null;

    // Console log results for each API
    const logSource = (name, data, result) => {
        if (data && data.dailyTemps) {
            console.log(`[${cityName}] ${name.padEnd(16)} ${data.dailyTemps.length} days`);
        } else {
            console.log(`[${cityName}] ${name.padEnd(16)} FAILED - ${result.reason?.message || 'no data'}`);
        }
    };
    logSource('OpenWeather', owData, openWeatherResult);
    logSource('Open-Meteo', omData, openMeteoResult);
    logSource('WeatherAPI.com', waData, weatherApiResult);
    logSource('Tomorrow.io', tmData, tomorrowResult);
    logSource('VisualCrossing', vcData, visualCrossingResult);

    // Use OpenWeather as primary data source for display
    const currentWeather = owData ? owData.currentWeather : null;
    const dailyWeatherArray = owData ? owData.dailyWeatherArray : [];
    const allForecasts = owData ? owData.forecasts : [];

    // Gather all API sources for confidence calculation
    const allSources = [
        { name: 'OpenWeather', data: owData },
        { name: 'Open-Meteo', data: omData },
        { name: 'WeatherAPI', data: waData },
        { name: 'Tomorrow.io', data: tmData },
        { name: 'VisualCrossing', data: vcData }
    ];

    // Enrich "Extended" days with condition data from other APIs
    enrichExtendedForecasts(dailyWeatherArray, allSources);

    // Calculate per-day confidence by comparing temperature predictions from ALL sources
    const confidenceByDate = calculateConfidence(allSources, startDate, days);

    const activeSources = allSources.filter(s => s.data && s.data.dailyTemps && s.data.dailyTemps.length > 0);
    console.log(`[${cityName}] Active sources with data: ${activeSources.length}/${CONFIG.TOTAL_SOURCES} (${activeSources.map(s => s.name).join(', ')})`);
    console.log(`==========================================================\n`);

    return {
        city: cityName,
        startDate,
        days,
        forecasts: allForecasts,
        currentWeather,
        dailyWeatherArray,
        confidenceByDate,
        apiSources: {
            openWeather: owData !== null,
            openMeteo: omData !== null,
            weatherApi: waData !== null,
            tomorrowIo: tmData !== null,
            visualCrossing: vcData !== null
        }
    };
}

// ========== OPENWEATHER API (One Call 3.0) ==========
// Uses /onecall for 8-day forecast (with interval temps) + /day_summary for beyond 8 days
async function fetchFromOpenWeather(lat, lon, startDate, days) {
    let currentWeather = null;
    let dailyWeatherArray = [];
    const forecasts = [];
    const dailyTemps = [];

    const tripStart = new Date(startDate);
    const tripEnd = new Date(startDate);
    tripEnd.setDate(tripEnd.getDate() + days);

    // Step 1: One Call 3.0 — current weather + 8-day daily forecast with morn/day/eve/night temps
    let timezoneOffset = 0; // seconds offset from UTC
    try {
        const oneCallUrl = `${CONFIG.OPENWEATHER_BASE_URL}/data/3.0/onecall?lat=${lat}&lon=${lon}&appid=${CONFIG.OPENWEATHER_API_KEY}&units=metric&exclude=minutely,alerts`;
        const resp = await fetch(oneCallUrl);

        if (!resp.ok) {
            const errText = await resp.text();
            console.error('OpenWeather OneCall 3.0 error:', resp.status, errText);
        } else {
            const data = await resp.json();
            
            // Store timezone offset for proper local date calculation
            timezoneOffset = data.timezone_offset || 0;

            // Current weather
            if (data.current && data.current.weather && data.current.weather[0]) {
                currentWeather = {
                    icon: data.current.weather[0].icon,
                    condition: data.current.weather[0].main,
                    temp: Math.round(data.current.temp)
                };
            }

            // Daily forecast (up to 8 days) — all 4 intervals guaranteed
            if (data.daily) {
                data.daily.forEach(day => {
                    // Use timezone offset to get the LOCAL date for this city
                    const localTimestamp = (day.dt + timezoneOffset) * 1000;
                    const date = new Date(localTimestamp).toISOString().split('T')[0];
                    const dateObj = new Date(date);

                    if (dateObj >= tripStart && dateObj < tripEnd) {
                        dailyWeatherArray.push({
                            dt: day.dt,
                            date,
                            icon: day.weather[0].icon,
                            condition: day.weather[0].main,
                            description: day.weather[0].description,
                            temp: Math.round(day.temp.day)
                        });

                        const avgTemp = Math.round(((day.temp.morn + day.temp.day + day.temp.eve + day.temp.night) / 4) * 10) / 10;
                        dailyTemps.push({ date, temp: avgTemp });

                        forecasts.push(
                            { date, interval: 'morning', temp: Math.round(day.temp.morn), humidity: day.humidity, cloud: day.clouds, pressure: day.pressure, wind: day.wind_speed },
                            { date, interval: 'afternoon', temp: Math.round(day.temp.day), humidity: day.humidity, cloud: day.clouds, pressure: day.pressure, wind: day.wind_speed },
                            { date, interval: 'evening', temp: Math.round(day.temp.eve), humidity: day.humidity, cloud: day.clouds, pressure: day.pressure, wind: day.wind_speed },
                            { date, interval: 'night', temp: Math.round(day.temp.night), humidity: day.humidity, cloud: day.clouds, pressure: day.pressure, wind: day.wind_speed }
                        );
                    }
                });
            }
        }
    } catch (e) {
        console.error('OpenWeather OneCall error:', e.message);
    }

    // Step 2: For days beyond the 8-day forecast, use day_summary (up to 1.5 years ahead)
    const coveredDates = new Set(dailyTemps.map(d => d.date));

    for (let i = 0; i < days; i++) {
        const dateObj = new Date(tripStart);
        dateObj.setDate(dateObj.getDate() + i);
        const dateStr = dateObj.toISOString().split('T')[0];

        if (!coveredDates.has(dateStr)) {
            try {
                const url = `${CONFIG.OPENWEATHER_BASE_URL}/data/3.0/onecall/day_summary?lat=${lat}&lon=${lon}&date=${dateStr}&appid=${CONFIG.OPENWEATHER_API_KEY}&units=metric`;
                const resp = await fetch(url);

                if (resp.ok) {
                    const data = await resp.json();
                    if (data.temperature) {
                        const t = data.temperature;
                        const avgTemp = Math.round(((t.morning + t.afternoon + t.evening + t.night) / 4) * 10) / 10;
                        dailyTemps.push({ date: dateStr, temp: avgTemp });

                        const hum = data.humidity?.afternoon || null;
                        const cloud = data.cloud_cover?.afternoon || null;
                        const pres = data.pressure?.afternoon || null;
                        const wind = data.wind?.max?.speed || null;
                        const precip = data.precipitation?.total || 0;

                        // Infer condition from cloud cover and precipitation
                        let inferredCondition = 'Extended';
                        let inferredIcon = null;
                        if (precip > 5) {
                            inferredCondition = 'Rain';
                            inferredIcon = '10d';
                        } else if (precip > 0.5) {
                            inferredCondition = 'Drizzle';
                            inferredIcon = '09d';
                        } else if (cloud !== null && cloud > 75) {
                            inferredCondition = 'Clouds';
                            inferredIcon = '04d';
                        } else if (cloud !== null && cloud > 40) {
                            inferredCondition = 'Clouds';
                            inferredIcon = '03d';
                        } else if (cloud !== null && cloud > 15) {
                            inferredCondition = 'Clouds';
                            inferredIcon = '02d';
                        } else if (cloud !== null) {
                            inferredCondition = 'Clear';
                            inferredIcon = '01d';
                        }

                        dailyWeatherArray.push({
                            dt: Math.floor(dateObj.getTime() / 1000),
                            date: dateStr,
                            icon: inferredIcon,
                            condition: inferredCondition,
                            description: inferredCondition === 'Extended' ? 'Statistical forecast' : inferredCondition,
                            temp: Math.round(t.afternoon)
                        });

                        forecasts.push(
                            { date: dateStr, interval: 'morning', temp: Math.round(t.morning), humidity: hum, cloud, pressure: pres, wind },
                            { date: dateStr, interval: 'afternoon', temp: Math.round(t.afternoon), humidity: hum, cloud, pressure: pres, wind },
                            { date: dateStr, interval: 'evening', temp: Math.round(t.evening), humidity: hum, cloud, pressure: pres, wind },
                            { date: dateStr, interval: 'night', temp: Math.round(t.night), humidity: hum, cloud, pressure: pres, wind }
                        );
                    }
                } else {
                    console.error(`OpenWeather day_summary error for ${dateStr}:`, resp.status);
                }
            } catch (e) {
                console.error(`OpenWeather day_summary error for ${dateStr}:`, e.message);
            }
        }
    }

    return { currentWeather, dailyWeatherArray, forecasts, dailyTemps };
}

// ========== WMO WEATHER CODE MAPPING ==========
function wmoCodeToCondition(code) {
    const map = {
        0: { condition: 'Clear', icon: '01d' },
        1: { condition: 'Clear', icon: '01d' },
        2: { condition: 'Clouds', icon: '02d' },
        3: { condition: 'Clouds', icon: '04d' },
        45: { condition: 'Fog', icon: '50d' },
        48: { condition: 'Fog', icon: '50d' },
        51: { condition: 'Drizzle', icon: '09d' },
        53: { condition: 'Drizzle', icon: '09d' },
        55: { condition: 'Drizzle', icon: '09d' },
        56: { condition: 'Drizzle', icon: '09d' },
        57: { condition: 'Drizzle', icon: '09d' },
        61: { condition: 'Rain', icon: '10d' },
        63: { condition: 'Rain', icon: '10d' },
        65: { condition: 'Rain', icon: '10d' },
        66: { condition: 'Rain', icon: '13d' },
        67: { condition: 'Rain', icon: '13d' },
        71: { condition: 'Snow', icon: '13d' },
        73: { condition: 'Snow', icon: '13d' },
        75: { condition: 'Snow', icon: '13d' },
        77: { condition: 'Snow', icon: '13d' },
        80: { condition: 'Rain', icon: '09d' },
        81: { condition: 'Rain', icon: '09d' },
        82: { condition: 'Rain', icon: '09d' },
        85: { condition: 'Snow', icon: '13d' },
        86: { condition: 'Snow', icon: '13d' },
        95: { condition: 'Thunderstorm', icon: '11d' },
        96: { condition: 'Thunderstorm', icon: '11d' },
        99: { condition: 'Thunderstorm', icon: '11d' }
    };
    return map[code] || null;
}

// ========== OPEN-METEO API ==========
// Free tier: up to 16 days of forecast from today
async function fetchFromOpenMeteo(lat, lon, startDate, days) {
    // Cap to Open-Meteo's max forecast range (16 days from today)
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const maxEndDate = new Date(today);
    maxEndDate.setDate(maxEndDate.getDate() + 15); // 16 days including today

    const requestedEnd = new Date(startDate);
    requestedEnd.setDate(requestedEnd.getDate() + days - 1);

    // Clamp start and end dates to the valid range
    const startObj = new Date(startDate);
    const effectiveStart = startObj < today ? today : startObj;
    const effectiveEnd = requestedEnd > maxEndDate ? maxEndDate : requestedEnd;

    if (effectiveStart > effectiveEnd) {
        // Entire trip is outside Open-Meteo's range
        return { dailyTemps: [], hourlyByDate: {} };
    }

    const startStr = effectiveStart.toISOString().split('T')[0];
    const endStr = effectiveEnd.toISOString().split('T')[0];

    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}`
        + `&daily=temperature_2m_max,temperature_2m_min,temperature_2m_mean,weathercode,windspeed_10m_max,precipitation_probability_max`
        + `&hourly=temperature_2m`
        + `&start_date=${startStr}&end_date=${endStr}`
        + `&timezone=auto`;
    
    const dailyTemps = [];
    const hourlyByDate = {};
    
    try {
        const resp = await fetch(url);
        if (!resp.ok) {
            console.error('Open-Meteo error:', resp.status, await resp.text());
            return { dailyTemps, hourlyByDate };
        }
        
        const data = await resp.json();
        
        // Daily data
        if (data.daily && data.daily.time) {
            data.daily.time.forEach((date, i) => {
                const mean = data.daily.temperature_2m_mean ? data.daily.temperature_2m_mean[i] : null;
                const max = data.daily.temperature_2m_max ? data.daily.temperature_2m_max[i] : null;
                const min = data.daily.temperature_2m_min ? data.daily.temperature_2m_min[i] : null;
                const weatherCode = data.daily.weathercode ? data.daily.weathercode[i] : null;
                const wind = data.daily.windspeed_10m_max ? data.daily.windspeed_10m_max[i] : null;
                const precipProb = data.daily.precipitation_probability_max ? data.daily.precipitation_probability_max[i] : null;
                
                const avgTemp = mean !== null ? mean : (max !== null && min !== null ? (max + min) / 2 : null);
                
                // Map WMO code to condition/icon
                const wmoInfo = weatherCode !== null ? wmoCodeToCondition(weatherCode) : null;
                
                if (avgTemp !== null) {
                    dailyTemps.push({
                        date,
                        temp: Math.round(avgTemp * 10) / 10,
                        max,
                        min,
                        weatherCode,
                        condition: wmoInfo ? wmoInfo.condition : null,
                        icon: wmoInfo ? wmoInfo.icon : null,
                        wind,
                        precipProb
                    });
                }
            });
        }
        
        // Hourly data grouped by date for interval comparison
        if (data.hourly && data.hourly.time) {
            data.hourly.time.forEach((timeStr, i) => {
                const date = timeStr.split('T')[0];
                const hour = parseInt(timeStr.split('T')[1].split(':')[0]);
                if (!hourlyByDate[date]) hourlyByDate[date] = {};
                
                let interval;
                if (hour >= 6 && hour < 12) interval = 'morning';
                else if (hour >= 12 && hour < 18) interval = 'afternoon';
                else if (hour >= 18 && hour < 22) interval = 'evening';
                else interval = 'night';
                
                if (!hourlyByDate[date][interval]) hourlyByDate[date][interval] = [];
                hourlyByDate[date][interval].push(data.hourly.temperature_2m[i]);
            });
        }
    } catch (e) {
        console.error('Open-Meteo error:', e.message);
    }
    
    return { dailyTemps, hourlyByDate };
}

// ========== WEATHERAPI.COM ==========
async function fetchFromWeatherApi(cityName, startDate, days) {
    const dailyTemps = [];

    // Calculate how many days from today we need to cover the trip
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const start = new Date(startDate);
    const daysFromNow = Math.max(1, Math.ceil((start - today) / (1000 * 60 * 60 * 24)) + days);
    // WeatherAPI free tier supports up to 3 days, paid up to 14
    const url = `http://api.weatherapi.com/v1/forecast.json?key=${CONFIG.WEATHERAPI_KEY}&q=${encodeURIComponent(cityName)}&days=${Math.min(daysFromNow, 14)}`;

    try {
        const resp = await fetch(url);
        if (!resp.ok) {
            const errText = await resp.text();
            console.error('WeatherAPI.com error:', resp.status, errText);
            return { dailyTemps };
        }

        const data = await resp.json();

        if (data.forecast && data.forecast.forecastday) {
            const tripStart = new Date(startDate);
            const tripEnd = new Date(startDate);
            tripEnd.setDate(tripEnd.getDate() + days);

            data.forecast.forecastday.forEach(day => {
                const dateObj = new Date(day.date);
                if (dateObj >= tripStart && dateObj < tripEnd) {
                    dailyTemps.push({
                        date: day.date,
                        temp: day.day.avgtemp_c,
                        max: day.day.maxtemp_c,
                        min: day.day.mintemp_c,
                        condition: day.day.condition ? day.day.condition.text : ''
                    });
                }
            });
        }
    } catch (e) {
        console.error('WeatherAPI.com error:', e.message);
    }

    return { dailyTemps };
}

// ========== TOMORROW.IO ==========
async function fetchFromTomorrowIo(lat, lon, startDate, days) {
    const dailyTemps = [];
    
    const url = `https://api.tomorrow.io/v4/weather/forecast?location=${lat},${lon}&apikey=${CONFIG.TOMORROW_API_KEY}`;
    
    try {
        const resp = await fetch(url);
        if (!resp.ok) {
            const errText = await resp.text();
            console.error('Tomorrow.io error:', resp.status, errText);
            return { dailyTemps };
        }
        
        const data = await resp.json();
        
        if (data.timelines && data.timelines.daily) {
            const tripStart = new Date(startDate);
            const tripEnd = new Date(startDate);
            tripEnd.setDate(tripEnd.getDate() + days);
            
            data.timelines.daily.forEach(day => {
                const date = day.time.split('T')[0];
                const dateObj = new Date(date);
                if (dateObj >= tripStart && dateObj < tripEnd) {
                    const vals = day.values;
                    const avg = (vals.temperatureMax !== undefined && vals.temperatureMin !== undefined)
                        ? Math.round(((vals.temperatureMax + vals.temperatureMin) / 2) * 10) / 10
                        : vals.temperatureAvg || null;
                    
                    if (avg !== null) {
                        dailyTemps.push({
                            date,
                            temp: avg,
                            max: vals.temperatureMax,
                            min: vals.temperatureMin
                        });
                    }
                }
            });
        }
    } catch (e) {
        console.error('Tomorrow.io error:', e.message);
    }
    
    return { dailyTemps };
}

// ========== VISUAL CROSSING ==========
async function fetchFromVisualCrossing(cityName, startDate, days) {
    const dailyTemps = [];
    
    const endDateObj = new Date(startDate);
    endDateObj.setDate(endDateObj.getDate() + days - 1);
    const endDate = endDateObj.toISOString().split('T')[0];
    
    const url = `https://weather.visualcrossing.com/VisualCrossingWebServices/rest/services/timeline/${encodeURIComponent(cityName)}/${startDate}/${endDate}?unitGroup=metric&include=days&key=${CONFIG.VISUALCROSSING_KEY}&contentType=json`;
    
    try {
        const resp = await fetch(url);
        if (!resp.ok) {
            const errText = await resp.text();
            console.error('Visual Crossing error:', resp.status, errText);
            return { dailyTemps };
        }
        
        const data = await resp.json();
        
        if (data.days) {
            data.days.forEach(day => {
                const avg = day.temp !== undefined ? day.temp : 
                    (day.tempmax !== undefined && day.tempmin !== undefined ? (day.tempmax + day.tempmin) / 2 : null);
                
                if (avg !== null) {
                    dailyTemps.push({
                        date: day.datetime,
                        temp: Math.round(avg * 10) / 10,
                        max: day.tempmax,
                        min: day.tempmin,
                        condition: day.conditions || ''
                    });
                }
            });
        }
    } catch (e) {
        console.error('Visual Crossing error:', e.message);
    }
    
    return { dailyTemps };
}

// ========== ENRICH EXTENDED FORECASTS ==========
// For days where OpenWeather only has day_summary (condition='Extended'),
// pull weather condition/icon from other API sources
function enrichExtendedForecasts(dailyWeatherArray, allSources) {
    dailyWeatherArray.forEach(day => {
        if (day.condition !== 'Extended') return;

        // Try each alternative source for condition data
        for (const source of allSources) {
            if (!source.data || !source.data.dailyTemps) continue;
            const match = source.data.dailyTemps.find(d => d.date === day.date);
            if (match && match.condition && match.condition.toLowerCase() !== 'extended') {
                day.condition = match.condition;
                day.description = match.condition;
                if (match.icon) {
                    day.icon = match.icon;
                }
                console.log(`[Enriched] ${day.date}: ${source.name} -> ${match.condition}`);
                return;
            }
        }

        // If no source had a named condition, try to infer from cloud_cover/precipitation
        // from the day_summary data that was already fetched
        console.log(`[Enriched] ${day.date}: No condition data from any source, remains Extended`);
    });
}

// ========== CONFIDENCE CALCULATION ==========
// Deterministic formula: lower stdDev ALWAYS = higher confidence for same day.
// Further dates amplify stdDev impact. Missing APIs penalize.
// ========== HOURLY FORECAST FOR AI TOOL ==========
// Uses One Call 3.0 hourly (within 48 h) or Open-Meteo hourly (up to 16 days)
async function fetchHourlyForCity(cityName, date) {
    // Geocode
    const geoUrl = `${CONFIG.OPENWEATHER_BASE_URL}/geo/1.0/direct?q=${encodeURIComponent(cityName)}&limit=1&appid=${CONFIG.OPENWEATHER_API_KEY}`;
    const geoResp = await fetch(geoUrl);
    if (!geoResp.ok) throw new Error(`Geocoding failed for ${cityName}`);
    const geoData = await geoResp.json();
    if (!geoData[0]) throw new Error(`City not found: ${cityName}`);
    const { lat, lon } = geoData[0];
    const resolvedCity = geoData[0].name + (geoData[0].country ? `, ${geoData[0].country}` : '');

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const targetDate = new Date(date);
    const daysAhead = Math.floor((targetDate - today) / (1000 * 60 * 60 * 24));

    const hours = [];

    if (daysAhead <= 1) {
        // ---- One Call 3.0 hourly (rich data: temp, description, wind, humidity, pop) ----
        try {
            const url = `${CONFIG.OPENWEATHER_BASE_URL}/data/3.0/onecall?lat=${lat}&lon=${lon}&appid=${CONFIG.OPENWEATHER_API_KEY}&units=metric&exclude=minutely,daily,alerts`;
            const resp = await fetch(url);
            if (resp.ok) {
                const data = await resp.json();
                const tzOffset = data.timezone_offset || 0;
                (data.hourly || []).forEach(h => {
                    const localMs = (h.dt + tzOffset) * 1000;
                    const localDate = new Date(localMs).toISOString().split('T')[0];
                    if (localDate !== date) return;
                    const localHour = new Date(localMs).getUTCHours();
                    hours.push({
                        hour: String(localHour).padStart(2, '0') + ':00',
                        temp: Math.round(h.temp) + '°C',
                        feelsLike: Math.round(h.feels_like) + '°C',
                        condition: h.weather?.[0]?.main || null,
                        description: h.weather?.[0]?.description || null,
                        humidity: h.humidity != null ? h.humidity + '%' : null,
                        windSpeed: h.wind_speed != null ? Math.round(h.wind_speed) + ' m/s' : null,
                        precipProb: h.pop != null ? Math.round(h.pop * 100) + '%' : null
                    });
                });
            }
        } catch (e) {
            console.error('One Call hourly error:', e.message);
        }
    }

    // If One Call gave nothing (or date is beyond 48 h), fall back to Open-Meteo hourly
    if (hours.length === 0 && daysAhead <= 15) {
        try {
            const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}`
                + `&hourly=temperature_2m,apparent_temperature,weathercode,windspeed_10m,relativehumidity_2m,precipitation_probability`
                + `&start_date=${date}&end_date=${date}&timezone=auto`;
            const resp = await fetch(url);
            if (resp.ok) {
                const data = await resp.json();
                if (data.hourly && data.hourly.time) {
                    data.hourly.time.forEach((timeStr, i) => {
                        const hour = timeStr.split('T')[1] || timeStr.slice(-5);
                        const wmo = wmoCodeToCondition(data.hourly.weathercode?.[i]);
                        hours.push({
                            hour: hour.slice(0, 5),
                            temp: data.hourly.temperature_2m?.[i] != null ? Math.round(data.hourly.temperature_2m[i]) + '°C' : null,
                            feelsLike: data.hourly.apparent_temperature?.[i] != null ? Math.round(data.hourly.apparent_temperature[i]) + '°C' : null,
                            condition: wmo ? wmo.condition : null,
                            description: null,
                            humidity: data.hourly.relativehumidity_2m?.[i] != null ? data.hourly.relativehumidity_2m[i] + '%' : null,
                            windSpeed: data.hourly.windspeed_10m?.[i] != null ? Math.round(data.hourly.windspeed_10m[i]) + ' km/h' : null,
                            precipProb: data.hourly.precipitation_probability?.[i] != null ? data.hourly.precipitation_probability[i] + '%' : null
                        });
                    });
                }
            }
        } catch (e) {
            console.error('Open-Meteo hourly error:', e.message);
        }
    }

    if (hours.length === 0) {
        return { error: `Hourly data not available for ${resolvedCity} on ${date}. Hourly forecasts are only available up to ~16 days from today.` };
    }

    return { city: resolvedCity, date, source: daysAhead <= 1 ? 'OpenWeatherMap' : 'Open-Meteo', hours };
}

function calculateConfidence(allSources, startDate, days) {
    const confidenceByDate = {};

    // Generate all dates in the range
    const dateObj = new Date(startDate);
    for (let i = 0; i < days; i++) {
        const dateStr = dateObj.toISOString().split('T')[0];
        confidenceByDate[dateStr] = { confidence: null, sources: 0 };
        dateObj.setDate(dateObj.getDate() + 1);
    }

    for (const dateStr of Object.keys(confidenceByDate)) {
        const temps = [];
        const sourceNames = [];

        allSources.forEach(source => {
            if (source.data && source.data.dailyTemps) {
                const match = source.data.dailyTemps.find(d => d.date === dateStr);
                if (match) {
                    temps.push(match.temp);
                    sourceNames.push(source.name);
                }
            }
        });

        // How far in the future is this date
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const forecastDate = new Date(dateStr);
        const daysAhead = Math.max(0, Math.floor((forecastDate - today) / (1000 * 60 * 60 * 24)));

        if (temps.length >= 2) {
            // Standard deviation across all sources
            const mean = temps.reduce((a, b) => a + b, 0) / temps.length;
            const variance = temps.reduce((sum, t) => sum + Math.pow(t - mean, 2), 0) / temps.length;
            const stdDev = Math.sqrt(variance);

            // --- Deterministic confidence formula ---
            // 1. Agreement penalty: stdDev impact INCREASES with distance
            //    Multiplier grows with days ahead so far-future disagreement hurts more
            const distanceMultiplier = 1 + (daysAhead * 0.12);
            const agreementPenalty = stdDev * 6 * distanceMultiplier;

            // 2. Time decay: flat penalty per day ahead
            const timePenalty = daysAhead * 0.5;

            // 3. Missing source penalty: -7.5% per missing API (out of 5 total)
            const missingPenalty = (CONFIG.TOTAL_SOURCES - temps.length) * 7.5;

            const confidence = Math.max(5, Math.min(99, Math.round(100 - agreementPenalty - timePenalty - missingPenalty)));

            confidenceByDate[dateStr] = {
                confidence,
                sources: temps.length,
                sourceNames,
                stdDev: Math.round(stdDev * 10) / 10,
                temps,
                daysAhead
            };
        } else if (temps.length === 1) {
            // Single source: inherently lower confidence, decays faster with time
            const confidence = Math.max(1, Math.min(50, Math.round(55 - daysAhead * 2.5)));

            confidenceByDate[dateStr] = {
                confidence,
                sources: 1,
                sourceNames,
                stdDev: null,
                temps,
                daysAhead
            };
        } else {
            confidenceByDate[dateStr] = {
                confidence: null,
                sources: 0,
                sourceNames: [],
                stdDev: null,
                temps: [],
                daysAhead
            };
        }
    }

    return confidenceByDate;
}

// AI Chat endpoint
app.post('/api/ai/chat', async (req, res) => {
    try {
        const { message, history = [], tripContext, weatherContext } = req.body;

        if (!genAI) {
            return res.status(503).json({ error: 'AI service is not configured. Missing GEMINI_API_KEY.' });
        }

        const tools = [{
            functionDeclarations: [
                {
                    name: 'get_weather_for_city',
                    description: 'Fetch a weather forecast for any city over a given date range. Use this when the user asks about weather for a city not already in their trip, or needs fresh data for specific dates.',
                    parameters: {
                        type: 'OBJECT',
                        properties: {
                            city: { type: 'STRING', description: 'The city name to look up (e.g. "Tokyo", "Paris")' },
                            startDate: { type: 'STRING', description: 'Start date in YYYY-MM-DD format' },
                            days: { type: 'INTEGER', description: 'Number of days to fetch (1–14)' }
                        },
                        required: ['city', 'startDate', 'days']
                    }
                },
                {
                    name: 'get_hourly_forecast',
                    description: 'Fetch a full 24-hour breakdown for a specific city and date, including hourly temperature, wind speed, wind direction, precipitation, and feels-like. Use this whenever the user asks about wind, wind speed, gusts, how cold it will feel, hour-by-hour conditions, or what time of day will be warmest/coldest/wettest.',
                    parameters: {
                        type: 'OBJECT',
                        properties: {
                            city: { type: 'STRING', description: 'The city name (e.g. "London")' },
                            date: { type: 'STRING', description: 'The date to get hourly data for, in YYYY-MM-DD format' }
                        },
                        required: ['city', 'date']
                    }
                }
            ]
        }];

        const today = new Date().toISOString().split('T')[0];
// This is how the ai will respond to the user, so you have to tell it all the information it needs, and make sure it's cheerful (dont make it evil hahahahahhaha)
        let systemInstruction = `You are a friendly and enthusiastic AI travel assistant inside a weather planning app.
You help users get the most out of their trips. Your job covers ALL of the following — never refuse any of these:
  - Weather forecasts and explanations
  - Wind conditions, wind speed, gusts, and how cold it will feel
  - What to pack and what to wear
  - Activity and attraction suggestions for any city (sightseeing, outdoor activities, restaurants, nightlife, sports, culture, etc.)
  - Weather-appropriate activity recommendations (e.g. "it'll be rainy — here are some great indoor things to do")
  - General travel tips, local customs, transport advice
  - Answering questions like "what should I do in X?", "what's fun in X?", "what are the best places to visit in X?"

You have broad knowledge of cities, attractions, and things to do worldwide. Use it freely.
When suggesting activities, tailor them to the forecast weather where possible — but if the user just asks what to do, give great suggestions regardless.
Today's date is ${today}.
Temperatures in the weather data are in Celsius.

TOOL USE RULES — follow these strictly:
- If the user asks about weather for a city not in the loaded weather data, call get_weather_for_city first.
- If the user asks about wind, wind speed, gusts, feels-like temperature, or hour-by-hour conditions, ALWAYS call get_hourly_forecast. Never claim you don't have wind data — you can always fetch it.
- If comparing multiple cities, call the necessary tools for ALL cities before replying. Do not answer until you have data for every city being compared.
- Never stop halfway through answering to tell the user what you are about to do. If you need to call a tool, call it silently and then give the complete answer in one message.
- Never say "I don't have wind information" or "my tools don't include wind" — get_hourly_forecast always includes wind data.

Give thorough, helpful answers. If the user asks a multi-part question, answer every part. Longer answers are fine when the question warrants it.
Be cheerful, kind, and honest. Don't refuse reasonable travel questions.

FORMATTING RULES — follow these strictly:
- Do NOT use any markdown formatting: no asterisks (*), no double asterisks (**), no hyphens as bullet points, no pound signs (#) for headings.
- Write in plain conversational prose or use simple numbered lists (1. 2. 3.) when you need to list things.
- Never bold or italicise text. Just write naturally.
- Do NOT use brackets (parentheses) to add asides or clarifications inside sentences. If the information is worth saying, say it as part of the sentence. If it is not worth saying, leave it out entirely.

--- HOW FORECAST CONFIDENCE WORKS ---
Every forecast day has a confidence score (5–99%) shown as a coloured badge in the app.
The score is calculated by cross-referencing up to 5 independent weather APIs:
  1. OpenWeatherMap (One Call 3.0)
  2. Open-Meteo
  3. WeatherAPI.com
  4. Tomorrow.io
  5. Visual Crossing

The score is reduced by three factors:
  1. DISAGREEMENT (stdDev): How spread out the temperature predictions are across sources.
     The further into the future, the more disagreement is penalised.
     Formula contribution: stdDev × 6 × (1 + daysAhead × 0.12)
    2. TIME DECAY: A flat −0.5% per day into the future. Further out = less reliable.
    3. MISSING SOURCES: −7.5% for each API that did not return data for that day (out of 5).

If only 1 source has data, confidence is capped at 50% and decays at 2.5% per day.
If no sources have data, confidence is null (shown as "—" in the app).

Colour coding in the UI: green ≈ 80%+, yellow ≈ 50–79%, red < 50%.

When a user asks about confidence, explain it in plain English. Examples:
- "Day X has 74% confidence — all 5 services broadly agree, but it's 6 days away so some uncertainty remains."
- "Day X is only 35% confident — it's 12 days out and the services disagree by 5°C on temperature."
The actual per-day confidence numbers are in the weather context below under the "confidence" field.

The app shows morning, afternoon, evening and night temperatures for each day.`;

        if (tripContext && tripContext.cities && tripContext.cities.length > 0) {
            systemInstruction += `\n\n--- USER'S CURRENT TRIP ---\n${JSON.stringify(tripContext, null, 2)}`;
        }

        if (weatherContext && weatherContext.length > 0) {
            // Build a compact summary so we don't blow the context window
            const compactWeather = weatherContext.map(cw => {
                // Index forecast intervals by date for quick lookup
                const forecastByDate = {};
                (cw.forecasts || []).forEach(f => {
                    if (!forecastByDate[f.date]) forecastByDate[f.date] = [];
                    forecastByDate[f.date].push(f);
                });

                return {
                    city: cw.city,
                    startDate: cw.startDate,
                    days: cw.days,
                    forecast: (cw.dailyWeatherArray || []).map(d => {
                        const conf = cw.confidenceByDate && cw.confidenceByDate[d.date];
                        // Pull extra fields from any interval for this date
                        const intervals = forecastByDate[d.date] || [];
                        const any = intervals.find(f => f.humidity != null || f.wind != null || f.pressure != null || f.cloud != null) || {};
                        const windKmh = any.wind != null ? Math.round(any.wind * 3.6) : null;
                        return {
                            date: d.date,
                            condition: d.condition,
                            morn: d.tempMorn != null ? Math.round(d.tempMorn) + '°C' : null,
                            afternoon: d.tempAfternoon != null ? Math.round(d.tempAfternoon) + '°C' : null,
                            evening: d.tempEvening != null ? Math.round(d.tempEvening) + '°C' : null,
                            night: d.tempNight != null ? Math.round(d.tempNight) + '°C' : null,
                            humidity: any.humidity != null ? any.humidity + '%' : null,
                            wind: windKmh != null ? windKmh + ' km/h' : null,
                            pressure: any.pressure != null ? any.pressure + ' hPa' : null,
                            cloudCover: any.cloud != null ? any.cloud + '%' : null,
                            confidence: conf ? {
                                score: conf.confidence != null ? conf.confidence + '%' : null,
                                sources: conf.sources + '/5',
                                sourceNames: conf.sourceNames,
                                stdDev: conf.stdDev != null ? conf.stdDev + '°C spread' : null,
                                daysAhead: conf.daysAhead
                            } : null
                        };
                    })
                };
            });
            systemInstruction += `\n\n--- LOADED WEATHER DATA ---\n${JSON.stringify(compactWeather, null, 2)}`;
        }

        // Convert history to Gemini format
        const geminiHistory = history.map(h => ({
            role: h.role === 'user' ? 'user' : 'model',
            parts: [{ text: h.content }]
        }));

        // Run a full chat turn (including tool-call loop) for a given model name
        async function runChatWithModel(modelName) {
            const model = genAI.getGenerativeModel({ model: modelName, tools, systemInstruction });
            const chat = model.startChat({ history: geminiHistory });

            let result = await chat.sendMessage(message);
            let response = result.response;

            let maxIter = 5;
            while (maxIter-- > 0) {
                const parts = response.candidates?.[0]?.content?.parts || [];
                const fnCallParts = parts.filter(p => p.functionCall);
                if (fnCallParts.length === 0) break;

                const functionResults = [];
                for (const part of fnCallParts) {
                    const { name, args } = part.functionCall;
                    let fnResult;
                    try {
                        if (name === 'get_weather_for_city') {
                            const days = Math.min(Math.max(1, parseInt(args.days) || 3), 14);
                            const weatherData = await fetchWeatherForCity(args.city, args.startDate, days);
                            fnResult = {
                                city: weatherData.city,
                                startDate: weatherData.startDate,
                                days: weatherData.days,
                                forecast: (weatherData.dailyWeatherArray || []).map(d => ({
                                    date: d.date,
                                    condition: d.condition,
                                    morn: d.tempMorn != null ? Math.round(d.tempMorn) + '°C' : null,
                                    afternoon: d.tempAfternoon != null ? Math.round(d.tempAfternoon) + '°C' : null,
                                    evening: d.tempEvening != null ? Math.round(d.tempEvening) + '°C' : null,
                                    night: d.tempNight != null ? Math.round(d.tempNight) + '°C' : null
                                }))
                            };
                        } else if (name === 'get_hourly_forecast') {
                            fnResult = await fetchHourlyForCity(args.city, args.date);
                        } else {
                            fnResult = { error: 'Unknown function: ' + name };
                        }
                    } catch (e) {
                        fnResult = { error: e.message };
                    }
                    functionResults.push({
                        functionResponse: { name, response: fnResult }
                    });
                }

                result = await chat.sendMessage(functionResults);
                response = result.response;
            }

            return response.text();
        }

        // Try primary model, fall back to gemini-2.5-flash on rate-limit errors
        const PRIMARY_MODEL = 'gemini-2.5-flash'
        const FALLBACK_MODEL = 'gemini-2.5-flash-lite'
        let text;
        try {
            text = await runChatWithModel(PRIMARY_MODEL);
        } catch (primaryErr) {
            const msg = primaryErr.message || '';
            const isRateLimit = msg.includes('429') || msg.includes('503') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('quota');
            if (isRateLimit) {
                console.warn(`[AI] ${PRIMARY_MODEL} busy/unavailable, falling back to ${FALLBACK_MODEL}`);
                text = await runChatWithModel(FALLBACK_MODEL);
            } else {
                throw primaryErr;
            }
        }

        res.json({ reply: text });

    } catch (error) {
        console.error('AI chat error:', error);
        res.status(500).json({ error: 'AI chat failed: ' + (error.message || 'Unknown error') });
    }
});

// Start server with EADDRINUSE handling
const server = app.listen(PORT, () => {
    console.log(`Weather App Backend running on http://localhost:${PORT}`);
    console.log('Available endpoints:');
    console.log('  GET  /api/health     - Health check');
    console.log('  POST /api/weather    - Get weather for a trip');
    console.log('  GET  /api/trips      - Get all saved trips');
    console.log('  POST /api/trips      - Save a trip');
    console.log('  GET  /api/trips/:id  - Get a specific trip');
    console.log('  DELETE /api/trips/:id - Delete a trip');
    console.log('  POST /api/ai/chat    - AI travel assistant chat');
});

server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
        console.error(`\n[ERROR] Port ${PORT} is already in use.`);
        console.error('Another instance of the server may be running.');
        console.error(`To fix this, either:`);
        console.error(`  1. Stop the other process using port ${PORT}`);
        console.error(`  2. Set a different port: PORT=${PORT + 1} npm start`);
        console.error(`  3. On Windows: taskkill /F /IM node.exe`);
        process.exit(1);
    } else {
        throw err;
    }
});
