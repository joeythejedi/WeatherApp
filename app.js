//logic for the app


const CONFIG = {
    API_KEY: '8d2c463d2e1b9f28ee20ee8ebc2686e0',
//    API_BASE_URL: 'https://api.openweathermap.org/data/2.5/forecast',
    API_BASE_URL: 'https://api.openweathermap.org/data/3.0/onecall/day_summary',
    FORECAST_DAYS: 1, // Number of days to show in forecast
};

let cities = [];
// Each city will have: { name, date, days }

// DOM Elements
const cityInput = document.getElementById('cityInput');
const addCityBtn = document.getElementById('addCityBtn');
const cityList = document.getElementById('cityList');
const weatherDisplay = document.getElementById('weatherDisplay');
let dateInput = document.getElementById('dateInput');


// Remove old global date picker if present
const oldDateInput = document.getElementById('dateInput');
if (oldDateInput && oldDateInput.parentNode) {
    oldDateInput.parentNode.removeChild(oldDateInput);
}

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
    if (cities.some(c => c.name === cityName)) {
        alert('City already added');
        return;
    }
    // Default date: today, default days: 5
    const today = new Date();
    const defaultDate = today.toISOString().split('T')[0];
    cities.push({ name: cityName, date: defaultDate, days: 5 });
    cityInput.value = '';
    renderCityList();
    fetchWeatherForAllCities();
}

// Handle removing a city
function handleRemoveCity(cityName) {
    cities = cities.filter(city => city.name !== cityName);
    renderCityList();
    fetchWeatherForAllCities();
}

// Render the list of cities
function renderCityList() {
    if (cities.length === 0) {
        cityList.innerHTML = '';
        return;
    }
    cityList.innerHTML = cities.map((city, idx) => {
        // Min/max for date
        const minDate = '1979-01-02';
        const today = new Date();
        const maxDate = new Date(today.getFullYear(), today.getMonth(), today.getDate());
        maxDate.setFullYear(maxDate.getFullYear() + 1, maxDate.getMonth() + 6);
        const maxDateStr = maxDate.toISOString().split('T')[0];
        return `
        <div class="city-tag">
            <span>${city.name}</span>
            <input type="date" min="${minDate}" max="${maxDateStr}" value="${city.date}" onchange="handleCityDateChange('${city.name}', this.value)">
            <input type="number" min="1" max="7" value="${city.days}" style="width:50px;" onchange="handleCityDaysChange('${city.name}', this.value)">
            <button class="btn btn-remove" onclick="handleRemoveCity('${city.name}')">×</button>
        </div>
        `;
    }).join('');
}

// Expose handlers for date/days change
window.handleCityDateChange = function(cityName, newDate) {
    const city = cities.find(c => c.name === cityName);
    if (city) {
        city.date = newDate;
        fetchWeatherForAllCities();
    }
}
window.handleCityDaysChange = function(cityName, newDays) {
    const city = cities.find(c => c.name === cityName);
    if (city) {
        city.days = Math.max(1, Math.min(7, parseInt(newDays)));
        renderCityList(); // update input value
        fetchWeatherForAllCities();
    }
}

// Fetch weather for all cities (each with its own date/days)
async function fetchWeatherForAllCities() {
    if (cities.length === 0) {
        renderWeatherDisplay();
        return;
    }
    try {
        const weatherPromises = cities.map(city => fetchWeatherForCity(city.name, city.date, city.days));
        const weatherData = await Promise.all(weatherPromises);
        renderWeatherDisplay(false, weatherData);
    } catch (error) {
        console.error('Error fetching weather:', error);
        alert('Failed to fetch weather data. Please try again.');
    }
}

// Fetch weather for a single city (get coordinates, then fetch day_summary for N days, and current weather)
async function fetchWeatherForCity(cityName, startDate, days) {
    // 1. Get coordinates from geocoding API
    const geoUrl = `https://api.openweathermap.org/geo/1.0/direct?q=${encodeURIComponent(cityName)}&limit=1&appid=${CONFIG.API_KEY}`;
    const geoResp = await fetch(geoUrl);
    if (!geoResp.ok) throw new Error(`Failed to fetch coordinates for ${cityName}`);
    const geoData = await geoResp.json();
    if (!geoData[0]) throw new Error(`No coordinates found for ${cityName}`);
    const { lat, lon } = geoData[0];

    // 2. Fetch current weather (One Call API)
    const oneCallUrl = `https://api.openweathermap.org/data/3.0/onecall?lat=${lat}&lon=${lon}&appid=${CONFIG.API_KEY}`;
    let currentWeather = null;
    try {
        const oneCallResp = await fetch(oneCallUrl);
        if (oneCallResp.ok) {
            const oneCallData = await oneCallResp.json();
            console.log('One Call API data for', cityName, oneCallData);
            if (oneCallData.current && oneCallData.current.weather && oneCallData.current.weather[0]) {
                currentWeather = {
                    icon: oneCallData.current.weather[0].icon,
                    condition: oneCallData.current.weather[0].main
                };
                console.log('Current weather for', cityName, currentWeather);
            } else {
                console.log('No current weather found for', cityName);
            }
        } else {
            console.log('One Call API response not ok for', cityName, oneCallResp.status);
        }
    } catch (e) {
        console.error('Error fetching current weather for', cityName, e);
    }

    // 3. Fetch day_summary for the selected date and following N-1 days
    const allForecasts = [];
    let dateObj = new Date(startDate);
    for (let i = 0; i < days; i++) {
        const dateStr = dateObj.toISOString().split('T')[0];
        const url = `${CONFIG.API_BASE_URL}?lat=${lat}&lon=${lon}&date=${dateStr}&appid=${CONFIG.API_KEY}`;
        const response = await fetch(url);
        if (response.ok) {
            const data = await response.json();
            const processed = processWeatherData(cityName, data, dateStr);
            if (processed.forecasts.length > 0) {
                // Attach the date to each forecast
                processed.forecasts.forEach(f => f.date = new Date(dateStr));
                allForecasts.push(...processed.forecasts);
            }
        }
        dateObj.setDate(dateObj.getDate() + 1);
    }
    return {
        city: cityName,
        forecasts: allForecasts,
        currentWeather
    };
}

// Process One Call 3.0 day_summary data into usable format
function processWeatherData(cityName, data, date) {
    // The API returns temperature, humidity, etc. with sub-keys for morning, afternoon, evening, night
    const intervals = ['morning', 'afternoon', 'evening', 'night'];
    const forecasts = intervals.map(interval => {
        // Temperature
        const temp = data.temperature && data.temperature[interval] !== undefined ? data.temperature[interval] : null;
        // Humidity
        const humidity = data.humidity && data.humidity[interval] !== undefined ? data.humidity[interval] : null;
        // Cloud cover
        const cloud = data.cloud_cover && data.cloud_cover[interval] !== undefined ? data.cloud_cover[interval] : null;
        // Pressure
        const pressure = data.pressure && data.pressure[interval] !== undefined ? data.pressure[interval] : null;
        // Wind (max for the day)
        const wind = data.wind && data.wind.max ? data.wind.max : null;
        if (temp === null && humidity === null && cloud === null && pressure === null) return null;
        return {
            date: new Date(date),
            interval,
            temp: temp !== null ? Math.round(temp - 273.15) : null, // Convert from Kelvin to Celsius
            humidity,
            cloud,
            pressure,
            wind
        };
    }).filter(Boolean);
    return {
        city: cityName,
        forecasts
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

// Render a single city weather card for selected date and intervals
function renderCityWeatherCard(cityWeather) {
    // Use template for weather card
    const cardTemplate = document.getElementById('weather-card-template');
    const card = cardTemplate.content.cloneNode(true);
    card.querySelector('.city-name').textContent = cityWeather.city;
    // Current weather
    const currentWeatherDiv = card.querySelector('.current-weather');
    currentWeatherDiv.innerHTML = '';
    if (cityWeather.currentWeather) {
        const currentTemplate = document.getElementById('current-weather-template');
        const current = currentTemplate.content.cloneNode(true);
        current.querySelector('.weather-icon').src = `https://openweathermap.org/img/wn/${cityWeather.currentWeather.icon}@2x.png`;
        current.querySelector('.weather-icon').alt = cityWeather.currentWeather.condition;
        current.querySelector('.weather-condition').textContent = cityWeather.currentWeather.condition;
        currentWeatherDiv.appendChild(current);
    }
    // Forecasts
    const forecastGrid = card.querySelector('.forecast-grid');
    forecastGrid.innerHTML = '';
    if (!cityWeather.forecasts || cityWeather.forecasts.length === 0) {
        const noData = document.createElement('div');
        noData.className = 'day-forecast';
        noData.innerHTML = '<div class="description">No data available for this date.</div>';
        forecastGrid.appendChild(noData);
    } else {
        // Group forecasts by date
        const grouped = {};
        cityWeather.forecasts.forEach(f => {
            const dateStr = f.date.toISOString().split('T')[0];
            if (!grouped[dateStr]) grouped[dateStr] = [];
            grouped[dateStr].push(f);
        });
        const intervalLabels = {
            morning: 'Morning',
            afternoon: 'Afternoon',
            evening: 'Evening',
            night: 'Night'
        };
        Object.entries(grouped).forEach(([date, intervals]) => {
            const dayTemplate = document.getElementById('day-forecast-template');
            const dayCard = dayTemplate.content.cloneNode(true);
            dayCard.querySelector('.day').textContent = date;
            const intervalsDiv = dayCard.querySelector('.intervals');
            intervalsDiv.innerHTML = '';
            ['morning','afternoon','evening','night'].forEach(interval => {
                const f = intervals.find(x => x.interval === interval);
                if (f) {
                    const intervalTemplate = document.getElementById('interval-template');
                    const intervalDiv = intervalTemplate.content.cloneNode(true);
                    intervalDiv.querySelector('.interval-label').textContent = intervalLabels[interval];
                    intervalDiv.querySelector('.interval-temp').textContent = f.temp !== null ? f.temp + '°C' : 'N/A';
                    intervalsDiv.appendChild(intervalDiv);
                }
            });
            forecastGrid.appendChild(dayCard);
        });
    }
    // Return as HTML string
    const wrapper = document.createElement('div');
    wrapper.appendChild(card);
    return wrapper.innerHTML;
}

// Render current weather (icon and condition)
function renderCurrentWeather(currentWeather) {
    if (!currentWeather) {
        console.log('renderCurrentWeather: No currentWeather provided');
        return '';
    }
    const iconUrl = `https://openweathermap.org/img/wn/${currentWeather.icon}@2x.png`;
    return `
        <div class="current-weather" style="display:flex;align-items:center;gap:10px;margin-bottom:10px;">
            <img src="${iconUrl}" alt="Weather icon" style="width:48px;height:48px;">
            <span style="font-size:1.1em;">${currentWeather.condition}</span>
        </div>
    `;
}

// Initialize the app when DOM is loaded
document.addEventListener('DOMContentLoaded', init);
