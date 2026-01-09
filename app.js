// Weather Planning App
// Simple and easy to edit structure

// Configuration
const CONFIG = {
    // TODO: Add your OpenWeather API key here
    API_KEY: '', // Leave blank for now - add your API key from https://openweathermap.org/api
    API_BASE_URL: 'https://api.openweathermap.org/data/2.5/forecast',
    FORECAST_DAYS: 5, // Number of days to show in forecast
};

// State management
let cities = [];

// DOM Elements
const cityInput = document.getElementById('cityInput');
const addCityBtn = document.getElementById('addCityBtn');
const cityList = document.getElementById('cityList');
const weatherDisplay = document.getElementById('weatherDisplay');

// Initialize app
function init() {
    addCityBtn.addEventListener('click', handleAddCity);
    cityInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            handleAddCity();
        }
    });
    
    renderWeatherDisplay();
}

// Handle adding a city
function handleAddCity() {
    const cityName = cityInput.value.trim();
    
    if (!cityName) {
        alert('Please enter a city name');
        return;
    }
    
    if (cities.includes(cityName)) {
        alert('City already added');
        return;
    }
    
    cities.push(cityName);
    cityInput.value = '';
    
    renderCityList();
    fetchWeatherForAllCities();
}

// Handle removing a city
function handleRemoveCity(cityName) {
    cities = cities.filter(city => city !== cityName);
    renderCityList();
    fetchWeatherForAllCities();
}

// Render the list of cities
function renderCityList() {
    if (cities.length === 0) {
        cityList.innerHTML = '';
        return;
    }
    
    cityList.innerHTML = cities.map(city => `
        <div class="city-tag">
            <span>${city}</span>
            <button class="btn btn-remove" onclick="handleRemoveCity('${city}')">×</button>
        </div>
    `).join('');
}

// Fetch weather for all cities
async function fetchWeatherForAllCities() {
    if (cities.length === 0) {
        renderWeatherDisplay();
        return;
    }
    
    // Check if API key is configured
    if (!CONFIG.API_KEY) {
        renderWeatherDisplay(true);
        return;
    }
    
    // TODO: Implement actual API calls when API key is added
    // For now, show placeholder with API integration instructions
    renderWeatherDisplay(true);
    
    /* UNCOMMENT THIS SECTION WHEN API KEY IS ADDED:
    
    try {
        const weatherPromises = cities.map(city => fetchWeatherForCity(city));
        const weatherData = await Promise.all(weatherPromises);
        renderWeatherDisplay(false, weatherData);
    } catch (error) {
        console.error('Error fetching weather:', error);
        alert('Failed to fetch weather data. Please try again.');
    }
    
    */
}

// Fetch weather for a single city
async function fetchWeatherForCity(cityName) {
    const url = `${CONFIG.API_BASE_URL}?q=${encodeURIComponent(cityName)}&appid=${CONFIG.API_KEY}&units=metric`;
    
    const response = await fetch(url);
    
    if (!response.ok) {
        throw new Error(`Failed to fetch weather for ${cityName}`);
    }
    
    const data = await response.json();
    return processWeatherData(cityName, data);
}

// Process raw API data into usable format
function processWeatherData(cityName, data) {
    // OpenWeather API returns forecast in 3-hour intervals
    // Group by day and get one forecast per day
    const dailyForecasts = [];
    const processedDates = new Set();
    
    for (const item of data.list) {
        const date = new Date(item.dt * 1000);
        const dateString = date.toLocaleDateString();
        
        if (!processedDates.has(dateString) && dailyForecasts.length < CONFIG.FORECAST_DAYS) {
            processedDates.add(dateString);
            dailyForecasts.push({
                date: date,
                temp: Math.round(item.main.temp),
                description: item.weather[0].description,
                icon: item.weather[0].icon
            });
        }
    }
    
    return {
        city: cityName,
        forecasts: dailyForecasts
    };
}

// Render weather display
function renderWeatherDisplay(showApiNotice = false, weatherData = null) {
    if (cities.length === 0) {
        weatherDisplay.innerHTML = '<p class="placeholder-text">Add a city to start viewing weather forecasts</p>';
        return;
    }
    
    if (showApiNotice || !CONFIG.API_KEY) {
        weatherDisplay.innerHTML = `
            <div class="api-notice">
                <strong>⚠️ API Key Required</strong>
                <p style="margin-top: 10px;">
                    To display actual weather data, please add your OpenWeather API key to the app.js file:
                </p>
                <ol style="margin: 10px 0; padding-left: 20px;">
                    <li>Get a free API key from <a href="https://openweathermap.org/api" target="_blank">OpenWeather API</a></li>
                    <li>Open app.js and add your API key to the CONFIG.API_KEY field</li>
                    <li>Uncomment the API integration code in the fetchWeatherForAllCities function</li>
                </ol>
                <p style="margin-top: 10px;">
                    <strong>Cities added:</strong> ${cities.join(', ')}
                </p>
            </div>
            ${renderSampleWeatherCards()}
        `;
        return;
    }
    
    // Render actual weather data
    weatherDisplay.innerHTML = weatherData.map(cityWeather => renderCityWeatherCard(cityWeather)).join('');
}

// Render a sample weather card (for demonstration when API is not configured)
function renderSampleWeatherCards() {
    const sampleDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
    
    return cities.map(city => `
        <div class="city-weather-card">
            <h2>${city}</h2>
            <div class="forecast-grid">
                ${sampleDays.map((day, index) => `
                    <div class="day-forecast">
                        <div class="day">${day}</div>
                        <div class="temp">${15 + index}°C</div>
                        <div class="description">Sample data</div>
                    </div>
                `).join('')}
            </div>
        </div>
    `).join('');
}

// Render a single city weather card
function renderCityWeatherCard(cityWeather) {
    const daysOfWeek = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    
    return `
        <div class="city-weather-card">
            <h2>${cityWeather.city}</h2>
            <div class="forecast-grid">
                ${cityWeather.forecasts.map(forecast => `
                    <div class="day-forecast">
                        <div class="day">${daysOfWeek[forecast.date.getDay()]}</div>
                        <div class="temp">${forecast.temp}°C</div>
                        <div class="description">${forecast.description}</div>
                    </div>
                `).join('')}
            </div>
        </div>
    `;
}

// Initialize the app when DOM is loaded
document.addEventListener('DOMContentLoaded', init);
