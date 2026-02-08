//logic for the app

const CONFIG = {
    BACKEND_URL: 'http://localhost:3000/api',
    USE_BACKEND: true,
    TOTAL_SOURCES: 5 // Must match backend CONFIG.TOTAL_SOURCES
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

// Show an inline error message that auto-dismisses
function showCityError(message) {
    // Remove any existing error
    const existing = document.querySelector('.city-error-msg');
    if (existing) existing.remove();
    
    const errorDiv = document.createElement('div');
    errorDiv.className = 'city-error-msg';
    errorDiv.textContent = message;
    cityInputSection.querySelector('.input-group').after(errorDiv);
    
    setTimeout(() => {
        if (errorDiv.parentNode) errorDiv.remove();
    }, 5000);
}

// Handle adding a city
async function handleAddCity() {
    const rawCityName = cityInput.value.trim();
    // Capitalize first letter of each word
    const cityName = rawCityName.replace(/\b\w/g, c => c.toUpperCase());
    const days = parseInt(cityDays.value) || 3;
    
    if (!cityName) {
        alert('Please enter a city name');
        return;
    }
    
    if (!trip.startDate) {
        alert('Please set your trip start date first');
        return;
    }
    
    // Only block consecutive duplicate cities
    if (trip.cities.length > 0 && trip.cities[trip.cities.length - 1].name.toLowerCase() === cityName.toLowerCase()) {
        alert('Cannot add the same city consecutively. Add a different city in between.');
        return;
    }
    
    // Validate city name before adding
    try {
        addCityBtn.disabled = true;
        addCityBtn.textContent = 'Checking...';
        
        const validateResp = await fetch(`${CONFIG.BACKEND_URL}/validate-city?name=${encodeURIComponent(cityName)}`);
        const validateData = await validateResp.json();
        
        if (!validateData.valid) {
            showCityError(`"${cityName}" is not the name of a city`);
            addCityBtn.disabled = false;
            addCityBtn.textContent = 'Add City';
            return;
        }
    } catch (err) {
        showCityError(`Could not verify "${cityName}". Please check your connection and try again.`);
        addCityBtn.disabled = false;
        addCityBtn.textContent = 'Add City';
        return;
    }
    
    addCityBtn.disabled = false;
    addCityBtn.textContent = 'Add City';
    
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
    const days = Math.max(1, Math.min(30, parseInt(newDays) || 1));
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
            // Log API source info to browser console
            weatherData.forEach(cw => {
                console.log(`[${cw.city}] API sources:`, cw.apiSources);
                if (cw.confidenceByDate) {
                    Object.entries(cw.confidenceByDate).forEach(([date, conf]) => {
                        console.log(`  ${date}: ${conf.confidence}% confidence (${conf.sources}/${CONFIG.TOTAL_SOURCES} sources: ${conf.sourceNames?.join(', ') || 'none'})${conf.stdDev !== null ? ', stdDev: ' + conf.stdDev + '°C' : ''}`);
                    });
                }
            });
        } else {
            throw new Error('Backend is required. Please start the backend server.');
        }
        
        renderWeatherDisplay(weatherData);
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

// Render weather display
function renderWeatherDisplay(weatherData = null) {
    if (trip.cities.length === 0) {
        weatherDisplay.innerHTML = '<p class="placeholder-text">Add destinations to see weather forecasts for your trip</p>';
        return;
    }

    if (!weatherData) {
        weatherDisplay.innerHTML = '<p class="loading">Loading...</p>';
        return;
    }

    // Render as a continuous trip timeline
    weatherDisplay.innerHTML = `
        <div class="trip-weather-timeline">
            <h2>Your Trip's Weather Forecast</h2>
            ${weatherData.map((cityWeather, idx) => renderCityWeatherCard(cityWeather, idx)).join('')}
        </div>
    `;
}

// Get confidence color - green (high) to orange to red (low)
function getConfidenceColor(confidence) {
    // Clamp between 0 and 100
    const c = Math.max(0, Math.min(100, confidence));
    
    // Green (#27ae60) at 80+, Yellow (#f39c12) at 50, Orange (#e67e22) at 30, Red (#e74c3c) at 10
    if (c >= 75) {
        // Green zone: interpolate from bright green to yellow-green
        const t = (c - 75) / 25;
        const r = Math.round(39 + (0 - 39) * t);    // 39 -> towards green
        const g = Math.round(174 + (180 - 174) * t);
        const b = Math.round(96 + (80 - 96) * t);
        return `rgb(${r}, ${g}, ${b})`;
    } else if (c >= 50) {
        // Yellow zone
        const t = (c - 50) / 25;
        const r = Math.round(243 + (39 - 243) * t);
        const g = Math.round(156 + (174 - 156) * t);
        const b = Math.round(18 + (96 - 18) * t);
        return `rgb(${r}, ${g}, ${b})`;
    } else if (c >= 25) {
        // Orange zone  
        const t = (c - 25) / 25;
        const r = Math.round(230 + (243 - 230) * t);
        const g = Math.round(126 + (156 - 126) * t);
        const b = Math.round(34 + (18 - 34) * t);
        return `rgb(${r}, ${g}, ${b})`;
    } else {
        // Red zone
        const t = c / 25;
        const r = Math.round(231 + (230 - 231) * t);
        const g = Math.round(76 + (126 - 76) * t);
        const b = Math.round(60 + (34 - 60) * t);
        return `rgb(${r}, ${g}, ${b})`;
    }
}

// Get card gradient based on temperature and weather condition
function getCardGradient(temp, condition) {
    const cond = (condition || '').toLowerCase();
    
    // Weather-condition-based colors
    if (cond.includes('rain') || cond.includes('drizzle') || cond.includes('shower')) {
        // Rainy: blue tones
        return 'linear-gradient(135deg, #4a90d9 0%, #357abd 50%, #2c6fad 100%)';
    }
    if (cond.includes('snow') || cond.includes('sleet')) {
        return 'linear-gradient(135deg, #a8c8e8 0%, #89b4d8 50%, #6fa0c8 100%)';
    }
    if (cond.includes('thunder') || cond.includes('storm')) {
        return 'linear-gradient(135deg, #4a5568 0%, #2d3748 50%, #1a202c 100%)';
    }
    if (cond.includes('mist') || cond.includes('fog') || cond.includes('haze')) {
        return 'linear-gradient(135deg, #b0bec5 0%, #90a4ae 50%, #78909c 100%)';
    }
    if (cond === 'extended' || cond === 'unknown weather') {
        return 'linear-gradient(135deg, #9e9e9e 0%, #757575 50%, #616161 100%)';
    }
    
    // Overcast/cloudy: grey tones
    if (cond.includes('overcast') || cond.includes('cloud')) {
        return 'linear-gradient(135deg, #8e99a4 0%, #7b8a97 50%, #697b8a 100%)';
    }
    
    // Clear skies: use warm yellow tones even at lower temps
    if (cond.includes('clear') || cond.includes('sunny')) {
        if (temp === null || temp === undefined) {
            return 'linear-gradient(135deg, #fdd835 0%, #f9a825 100%)';
        }
        if (temp >= 35) return 'linear-gradient(135deg, #e53935 0%, #c62828 100%)';
        if (temp >= 30) return 'linear-gradient(135deg, #ef5350 0%, #e53935 100%)';
        if (temp >= 25) return 'linear-gradient(135deg, #ff7043 0%, #f4511e 100%)';
        if (temp >= 20) return 'linear-gradient(135deg, #ffa726 0%, #fb8c00 100%)';
        if (temp >= 15) return 'linear-gradient(135deg, #ffca28 0%, #ffa000 100%)';
        if (temp >= 10) return 'linear-gradient(135deg, #fdd835 0%, #f9a825 100%)';
        if (temp >= 5)  return 'linear-gradient(135deg, #ffe082 0%, #ffd54f 100%)';
        if (temp >= 0)  return 'linear-gradient(135deg, #fff59d 0%, #ffe082 100%)';
        return 'linear-gradient(135deg, #fff9c4 0%, #fff59d 100%)';
    }
    
    // Temperature-based colors for clear/other conditions
    if (temp === null || temp === undefined) {
        return 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)';
    }
    
    if (temp >= 35) {
        // Very hot: deep red
        return 'linear-gradient(135deg, #e53935 0%, #c62828 100%)';
    } else if (temp >= 30) {
        // Hot: red-orange
        return 'linear-gradient(135deg, #ef5350 0%, #e53935 100%)';
    } else if (temp >= 25) {
        // Warm: orange
        return 'linear-gradient(135deg, #ff7043 0%, #f4511e 100%)';
    } else if (temp >= 20) {
        // Pleasant warm: amber/orange
        return 'linear-gradient(135deg, #ffa726 0%, #fb8c00 100%)';
    } else if (temp >= 15) {
        // Mild: yellow-orange
        return 'linear-gradient(135deg, #ffca28 0%, #ffa000 100%)';
    } else if (temp >= 10) {
        // Cool: warm yellow
        return 'linear-gradient(135deg, #fdd835 0%, #f9a825 100%)';
    } else if (temp >= 5) {
        // Chilly: soft yellow
        return 'linear-gradient(135deg, #ffe082 0%, #ffd54f 100%)';
    } else if (temp >= 0) {
        // Cold: light blue
        return 'linear-gradient(135deg, #42a5f5 0%, #1e88e5 100%)';
    } else {
        // Freezing: icy blue
        return 'linear-gradient(135deg, #90caf9 0%, #42a5f5 100%)';
    }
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
        
        forecastHtml = Object.entries(grouped).sort(([a], [b]) => a.localeCompare(b)).map(([date, intervals]) => {
            // Find daily weather for this date
            let dailyInfo = '';
            if (cityWeather.dailyWeatherArray && cityWeather.dailyWeatherArray.length > 0) {
                const match = cityWeather.dailyWeatherArray.find(dw => {
                    // Handle both timestamp and date-string formats
                    const dwDate = dw.date ? dw.date : new Date(dw.dt * 1000).toISOString().split('T')[0];
                    return dwDate === date;
                });
                if (match) {
                    const isExtended = match.condition && match.condition.toLowerCase() === 'extended';
                    const displayCondition = isExtended ? 'Unknown weather' : match.condition;
                    const iconHtml = (match.icon && !isExtended)
                        ? `<img src="https://openweathermap.org/img/wn/${match.icon}@2x.png" alt="${displayCondition}" class="weather-icon-small">`
                        : (isExtended ? '<span class="unknown-weather-icon">❓</span>' : '');
                    dailyInfo = `
                        <div class="daily-overview">
                            ${iconHtml}
                            <span class="condition">${displayCondition}</span>
                            ${match.temp !== null ? `<span class="temp-overall">${match.temp}°C</span>` : ''}
                        </div>
                    `;
                }
            }
            
            // Confidence circle for this day
            let confidenceHtml = '';
            if (cityWeather.confidenceByDate && cityWeather.confidenceByDate[date]) {
                const conf = cityWeather.confidenceByDate[date];
                if (conf.confidence !== null) {
                    const color = getConfidenceColor(conf.confidence);
                    const sourcesText = `${conf.sources} of ${CONFIG.TOTAL_SOURCES} sources`;
                    const spreadText = conf.stdDev !== null ? `±${conf.stdDev}°C spread` : 'Single source';
                    const sourceList = conf.sourceNames && conf.sourceNames.length > 0 ? conf.sourceNames.join(' \u00b7 ') : '';
                    confidenceHtml = `
                        <div class="confidence-badge" style="border-color: ${color};">
                            <div class="confidence-label">Confidence</div>
                            <div class="confidence-value" style="color: ${color};">${conf.confidence}%</div>
                            <div class="confidence-tooltip">
                                <div class="tooltip-header" style="color: ${color};">${conf.confidence}% Confidence</div>
                                <div class="tooltip-row"><span class="tooltip-icon">📡</span> ${sourcesText}</div>
                                <div class="tooltip-row"><span class="tooltip-icon">🌡️</span> ${spreadText}</div>
                                ${sourceList ? `<div class="tooltip-sources">${sourceList}</div>` : ''}
                            </div>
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
            
            // Calculate average temp for color-coding when no daily match
            const temps = intervals.filter(f => f.temp !== null).map(f => f.temp);
            const avgTemp = temps.length > 0 ? temps.reduce((a, b) => a + b, 0) / temps.length : null;
            // Get the match and isExtended from above scope
            const match = cityWeather.dailyWeatherArray?.find(dw => {
                const dwDate = dw.date ? dw.date : new Date(dw.dt * 1000).toISOString().split('T')[0];
                return dwDate === date;
            });
            const isExtended = match?.condition?.toLowerCase() === 'extended';
            
            return `
                <div class="day-forecast" style="background: ${getCardGradient(match ? match.temp : avgTemp, match ? (isExtended ? 'extended' : match.condition) : null)};">
                    ${confidenceHtml}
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

            <div class="forecast-grid">
                ${forecastHtml}
            </div>
        </div>
    `;
}

// Initialize the app when DOM is loaded
document.addEventListener('DOMContentLoaded', init);
