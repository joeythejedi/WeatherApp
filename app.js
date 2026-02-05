//logic for the app

const CONFIG = {
    API_KEY: '8d2c463d2e1b9f28ee20ee8ebc2686e0',
    API_BASE_URL: 'https://api.openweathermap.org/data/3.0/onecall/day_summary',
    BACKEND_URL: 'http://localhost:3000/api', // Backend API URL
    USE_BACKEND: true, // Set to true when backend is running
};

// Trip state - now represents ONE continuous trip
let trip = {
    startDate: null,
    cities: [] // Each city: { name, startDate, days, endDate }
};

// DOM Elements (initialized in init)
let cityInput, addCityBtn, cityList, weatherDisplay, tripStartDate, cityDays, tripSummary, cityInputSection;

// Initialize app
function init() {
    // Get DOM elements
    cityInput = document.getElementById('cityInput');
    addCityBtn = document.getElementById('addCityBtn');
    cityList = document.getElementById('cityList');
    weatherDisplay = document.getElementById('weatherDisplay');
    tripStartDate = document.getElementById('tripStartDate');
    cityDays = document.getElementById('cityDays');
    tripSummary = document.getElementById('tripSummary');
    cityInputSection = document.getElementById('cityInputSection');

    // Set default trip start date to today
    const today = new Date();
    const todayStr = today.toISOString().split('T')[0];
    tripStartDate.value = todayStr;
    tripStartDate.min = todayStr;
    
    // Max date: 1.5 years from now
    const maxDate = new Date(today.getFullYear() + 1, today.getMonth() + 6, today.getDate());
    tripStartDate.max = maxDate.toISOString().split('T')[0];

    // Event listeners
    tripStartDate.addEventListener('change', handleTripDateChange);
    addCityBtn.addEventListener('click', handleAddCity);
    cityInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            handleAddCity();
        }
    });

    // Show city input section since we have a default date
    handleTripDateChange();
    
    renderWeatherDisplay();
}

// Handle trip start date change
function handleTripDateChange() {
    const dateValue = tripStartDate.value;
    if (dateValue) {
        trip.startDate = dateValue;
        cityInputSection.style.display = 'block';
        
        // If we already have cities, recalculate their dates
        if (trip.cities.length > 0) {
            recalculateCityDates();
            renderCityList();
            renderTripSummary();
            fetchWeatherForAllCities();
        }
    } else {
        cityInputSection.style.display = 'none';
    }
}

// Recalculate all city dates based on trip start date and days
function recalculateCityDates() {
    let currentDate = new Date(trip.startDate);
    
    trip.cities.forEach(city => {
        city.startDate = currentDate.toISOString().split('T')[0];
        const endDate = new Date(currentDate);
        endDate.setDate(endDate.getDate() + city.days);
        city.endDate = endDate.toISOString().split('T')[0];
        currentDate = endDate;
    });
}

// Get the next available start date (end date of last city, or trip start date)
function getNextStartDate() {
    if (trip.cities.length === 0) {
        return trip.startDate;
    }
    return trip.cities[trip.cities.length - 1].endDate;
}

// Handle adding a city
function handleAddCity() {
    const cityName = cityInput.value.trim();
    const days = parseInt(cityDays.value) || 3;
    
    if (!cityName) {
        alert('Please enter a city name');
        return;
    }
    
    if (!trip.startDate) {
        alert('Please set your trip start date first');
        return;
    }
    
    if (trip.cities.some(c => c.name.toLowerCase() === cityName.toLowerCase())) {
        alert('City already added to your trip');
        return;
    }
    
    // Calculate start and end dates for this city
    const startDate = getNextStartDate();
    const startDateObj = new Date(startDate);
    const endDateObj = new Date(startDateObj);
    endDateObj.setDate(endDateObj.getDate() + days);
    
    trip.cities.push({
        name: cityName,
        startDate: startDate,
        days: days,
        endDate: endDateObj.toISOString().split('T')[0]
    });
    
    cityInput.value = '';
    cityDays.value = 3; // Reset to default
    
    renderCityList();
    renderTripSummary();
    fetchWeatherForAllCities();
}

// Handle removing a city
function handleRemoveCity(index) {
    trip.cities.splice(index, 1);
    recalculateCityDates();
    renderCityList();
    renderTripSummary();
    fetchWeatherForAllCities();
}

// Handle changing days for a city
function handleCityDaysChange(index, newDays) {
    const days = Math.max(1, Math.min(14, parseInt(newDays) || 1));
    trip.cities[index].days = days;
    recalculateCityDates();
    renderCityList();
    renderTripSummary();
    fetchWeatherForAllCities();
}

// Expose handlers to window for inline event handlers
window.handleRemoveCity = handleRemoveCity;
window.handleCityDaysChange = handleCityDaysChange;

// Format date for display (DD/MM/YYYY)
function formatDate(dateStr) {
    const [yyyy, mm, dd] = dateStr.split('-');
    return `${dd}/${mm}/${yyyy}`;
}

// Render the trip summary
function renderTripSummary() {
    if (trip.cities.length === 0) {
        tripSummary.style.display = 'none';
        return;
    }
    
    const totalDays = trip.cities.reduce((sum, c) => sum + c.days, 0);
    const lastCity = trip.cities[trip.cities.length - 1];
    
    tripSummary.style.display = 'block';
    tripSummary.innerHTML = `
        <div class="summary-info">
            <span><strong>Total Trip:</strong> ${totalDays} days</span>
            <span><strong>Start:</strong> ${formatDate(trip.startDate)}</span>
            <span><strong>End:</strong> ${formatDate(lastCity.endDate)}</span>
            <span><strong>Cities:</strong> ${trip.cities.length}</span>
        </div>
    `;
}

// Render the list of cities as a trip itinerary
function renderCityList() {
    if (trip.cities.length === 0) {
        cityList.innerHTML = '<p class="no-cities">No destinations added yet. Add your first city above!</p>';
        return;
    }
    
    cityList.innerHTML = trip.cities.map((city, idx) => {
        return `
        <div class="city-tag trip-city" data-index="${idx}">
            <div class="city-header">
                <span class="city-number">${idx + 1}</span>
                <span class="city-name-tag">${city.name}</span>
                <button class="btn btn-remove" onclick="handleRemoveCity(${idx})">×</button>
            </div>
            <div class="city-dates">
                <span class="date-range">${formatDate(city.startDate)} → ${formatDate(city.endDate)}</span>
                <label>Days: 
                    <input type="number" min="1" max="14" value="${city.days}" 
                           onchange="handleCityDaysChange(${idx}, this.value)" class="days-input">
                </label>
            </div>
        </div>
        `;
    }).join('<div class="trip-connector">↓</div>');
}

// Fetch weather for all cities (each with its own date/days)
async function fetchWeatherForAllCities() {
    if (trip.cities.length === 0) {
        renderWeatherDisplay();
        return;
    }
    try {
        weatherDisplay.innerHTML = '<p class="loading">Loading weather data...</p>';
        
        let weatherData;
        if (CONFIG.USE_BACKEND) {
            weatherData = await fetchWeatherFromBackend();
        } else {
            const weatherPromises = trip.cities.map(city => 
                fetchWeatherForCity(city.name, city.startDate, city.days)
            );
            weatherData = await Promise.all(weatherPromises);
        }
        
        renderWeatherDisplay(false, weatherData);
    } catch (error) {
        console.error('Error fetching weather:', error);
        weatherDisplay.innerHTML = '<p class="error">Failed to fetch weather data. Please try again.</p>';
    }
}

// Fetch weather from backend API
async function fetchWeatherFromBackend() {
    const response = await fetch(`${CONFIG.BACKEND_URL}/weather`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trip })
    });
    
    if (!response.ok) throw new Error('Backend request failed');
    return response.json();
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

    // 2. Fetch current and daily weather (One Call API)
    const oneCallUrl = `https://api.openweathermap.org/data/3.0/onecall?lat=${lat}&lon=${lon}&appid=${CONFIG.API_KEY}`;
    let currentWeather = null;
    let dailyWeatherArray = [];
    try {
        const oneCallResp = await fetch(oneCallUrl);
        if (oneCallResp.ok) {
            const oneCallData = await oneCallResp.json();
            // Current weather
            if (oneCallData.current && oneCallData.current.weather && oneCallData.current.weather[0]) {
                currentWeather = {
                    icon: oneCallData.current.weather[0].icon,
                    condition: oneCallData.current.weather[0].main
                };
            }
            // Daily weather (all days)
            if (oneCallData.daily && oneCallData.daily.length > 0) {
                dailyWeatherArray = oneCallData.daily.map(day => {
                    return {
                        dt: day.dt,
                        icon: day.weather && day.weather[0] ? day.weather[0].icon : null,
                        condition: day.weather && day.weather[0] ? day.weather[0].main : '',
                        description: day.weather && day.weather[0] ? day.weather[0].description : '',
                        summary: day.summary || '',
                        temp: day.temp && day.temp.day ? Math.round(day.temp.day - 273.15) : null
                    };
                });
            }
        }
    } catch (e) {
        console.error('Error fetching current/daily weather for', cityName, e);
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
        currentWeather,
        dailyWeatherArray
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
    if (trip.cities.length === 0) {
        weatherDisplay.innerHTML = '<p class="placeholder-text">Add destinations to see weather forecasts for your trip</p>';
        return;
    }
    
    if (showApiNotice || !CONFIG.API_KEY) {
        weatherDisplay.innerHTML = `
            <div class="api-notice">
                <strong>⚠️ API Key Required</strong>
                <p>Please add your OpenWeather API key to use this app.</p>
            </div>
        `;
        return;
    }
    
    if (!weatherData) {
        weatherDisplay.innerHTML = '<p class="loading">Loading...</p>';
        return;
    }
    
    // Render as a continuous trip timeline
    weatherDisplay.innerHTML = `
        <div class="trip-weather-timeline">
            <h2>Your Trip Weather Forecast</h2>
            ${weatherData.map((cityWeather, idx) => renderCityWeatherCard(cityWeather, idx)).join('')}
        </div>
    `;
}

// Render a sample weather card (for demonstration when API is not configured)
function renderSampleWeatherCards() {
    const sampleDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
    
    return trip.cities.map(city => `
        <div class="city-weather-card">
            <h2>${city.name}</h2>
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
function renderCityWeatherCard(cityWeather, index) {
    const city = trip.cities[index];
    
    let forecastHtml = '';
    if (!cityWeather.forecasts || cityWeather.forecasts.length === 0) {
        forecastHtml = '<div class="no-data">No weather data available for these dates.</div>';
    } else {
        // Group forecasts by date
        const grouped = {};
        cityWeather.forecasts.forEach(f => {
            // Handle both Date objects and date strings
            const dateStr = typeof f.date === 'string' ? f.date : f.date.toISOString().split('T')[0];
            if (!grouped[dateStr]) grouped[dateStr] = [];
            grouped[dateStr].push(f);
        });
        
        const intervalLabels = {
            morning: 'Morning',
            afternoon: 'Afternoon',
            evening: 'Evening',
            night: 'Night'
        };
        
        forecastHtml = Object.entries(grouped).map(([date, intervals]) => {
            // Find daily weather for this date
            let dailyInfo = '';
            if (cityWeather.dailyWeatherArray && cityWeather.dailyWeatherArray.length > 0) {
                const match = cityWeather.dailyWeatherArray.find(dw => {
                    const dwDate = new Date(dw.dt * 1000).toISOString().split('T')[0];
                    return dwDate === date;
                });
                if (match) {
                    dailyInfo = `
                        <div class="daily-overview">
                            <img src="https://openweathermap.org/img/wn/${match.icon}@2x.png" alt="${match.condition}" class="weather-icon-small">
                            <span class="condition">${match.condition}</span>
                            ${match.temp !== null ? `<span class="temp-overall">${match.temp}°C</span>` : ''}
                        </div>
                    `;
                }
            }
            
            const intervalsHtml = ['morning', 'afternoon', 'evening', 'night'].map(interval => {
                const f = intervals.find(x => x.interval === interval);
                if (f) {
                    return `
                        <div class="interval">
                            <div class="interval-label">${intervalLabels[interval]}</div>
                            <div class="interval-temp">${f.temp !== null ? f.temp + '°C' : 'N/A'}</div>
                        </div>
                    `;
                }
                return '';
            }).join('');
            
            return `
                <div class="day-forecast">
                    <div class="day-header">
                        <div class="day">${formatDate(date)}</div>
                        ${dailyInfo}
                    </div>
                    <div class="intervals">${intervalsHtml}</div>
                </div>
            `;
        }).join('');
    }
    
    return `
        <div class="city-weather-card" data-city-index="${index}">
            <div class="city-weather-header">
                <span class="city-number">${index + 1}</span>
                <h3 class="city-name">${cityWeather.city}</h3>
                <span class="city-dates-badge">${formatDate(city.startDate)} - ${formatDate(city.endDate)}</span>
            </div>
            ${cityWeather.currentWeather ? `
                <div class="current-weather">
                    <img src="https://openweathermap.org/img/wn/${cityWeather.currentWeather.icon}@2x.png" alt="Current weather" class="weather-icon">
                    <span class="weather-condition">Now: ${cityWeather.currentWeather.condition}</span>
                </div>
            ` : ''}
            <div class="forecast-grid">
                ${forecastHtml}
            </div>
        </div>
    `;
}

// Initialize the app when DOM is loaded
document.addEventListener('DOMContentLoaded', init);
