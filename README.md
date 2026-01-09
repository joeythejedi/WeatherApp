# WeatherApp

This repository is for me to build my weather app, for my dissertation.

## Overview

A simple and elegant weather planning application that allows you to:
- View weather forecasts for multiple cities/countries
- See multi-day forecasts (up to 5 days)
- Plan trips by comparing weather across different locations
- Easy-to-use interface with clean design

## Getting Started

1. **Open the app**: Simply open `index.html` in your web browser
2. **Add cities**: Enter city names in the input field and click "Add City"
3. **View forecasts**: See weather forecasts for all your cities

## Setup OpenWeather API (Required for Real Data)

To display actual weather data:

1. Get a free API key from [OpenWeather API](https://openweathermap.org/api)
2. Open `app.js` file
3. Find the `CONFIG` object at the top of the file
4. Add your API key to the `API_KEY` field:
   ```javascript
   const CONFIG = {
       API_KEY: 'your-api-key-here',
       ...
   };
   ```
5. Uncomment the API integration code in the `fetchWeatherForAllCities` function (instructions are in the code)
6. Refresh the page and add cities to see real weather data

## File Structure

- `index.html` - Main HTML structure
- `styles.css` - All styling and responsive design
- `app.js` - Application logic and API integration
- `.gitignore` - Files to exclude from version control

## Features

- ✅ Add multiple cities
- ✅ Remove cities easily
- ✅ Multi-day forecast display
- ✅ Responsive design (works on mobile and desktop)
- ✅ Clean and simple UI
- ✅ Easy to edit and customize
- ✅ Clear placeholder for API integration

## Customization

The app is designed to be easy to edit:

- **Colors**: Edit the gradient and color values in `styles.css`
- **Number of days**: Change `FORECAST_DAYS` in the `CONFIG` object in `app.js`
- **Layout**: Modify the grid settings in the `.forecast-grid` class in `styles.css`
- **Text**: Update any labels or headings directly in `index.html`

## Browser Compatibility

Works in all modern browsers:
- Chrome
- Firefox
- Safari
- Edge

No build process or dependencies required!
