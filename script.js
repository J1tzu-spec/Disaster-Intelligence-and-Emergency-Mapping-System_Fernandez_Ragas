
// =====================================
// 1. INITIALIZE MAP
// =====================================

// Default location: Northern Mindanao, Philippines
const map = L.map("map").setView([8.1577, 124.2260], 9);

L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
}).addTo(map);

let currentMarker = null;


// =====================================
// 2. HTML ELEMENTS
// =====================================

const temperature = document.getElementById("temperature");
const weatherDescription = document.getElementById("weatherDescription");
const rainfall = document.getElementById("rainfall");
const windSpeed = document.getElementById("windSpeed");
const weatherLocation = document.getElementById("weatherLocation");

const locationStatus = document.getElementById("locationStatus");
const coordinates = document.getElementById("coordinates");
const lastUpdated = document.getElementById("lastUpdated");
const dataStatus = document.getElementById("dataStatus");

const connectionDot = document.getElementById("connectionDot");
const connectionText = document.getElementById("connectionText");


// =====================================
// 3. INTERNET CONNECTION STATUS
// =====================================

function checkConnection() {

    if (navigator.onLine) {
        connectionDot.style.background = "#22c55e";
        connectionText.textContent = "Online";
    } else {
        connectionDot.style.background = "#ef4444";
        connectionText.textContent = "Offline";
    }
}

window.addEventListener("online", checkConnection);
window.addEventListener("offline", checkConnection);

checkConnection();


// =====================================
// 4. DISPLAY SELECTED LOCATION
// =====================================

function selectLocation(lat, lon, name = "Selected Location") {

    if (currentMarker) {
        map.removeLayer(currentMarker);
    }

    currentMarker = L.marker([lat, lon])
        .addTo(map)
        .bindPopup(`<b>${name}</b><br>Latitude: ${lat.toFixed(4)}<br>Longitude: ${lon.toFixed(4)}`)
        .openPopup();

    map.setView([lat, lon], 13);

    coordinates.textContent =
        `${lat.toFixed(5)}, ${lon.toFixed(5)}`;

    locationStatus.textContent =
        `Selected location: ${name}`;

    weatherLocation.textContent = name;

    // Save selected location
    localStorage.setItem("diemsLocation", JSON.stringify({
        lat,
        lon,
        name
    }));

    getWeather(lat, lon, name);
}


// =====================================
// 5. GET WEATHER FROM OPEN-METEO
// =====================================

async function getWeather(lat, lon, name) {

    if (!navigator.onLine) {
        loadCachedWeather();
        return;
    }

    weatherDescription.textContent = "Loading weather...";
    dataStatus.textContent = "Fetching data...";

    const url =
        `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m,weather_code&timezone=auto`;

    try {

        const response = await fetch(url);

        if (!response.ok) {
            throw new Error("Weather data unavailable.");
        }

        const data = await response.json();
        const current = data.current;

        const weatherInfo = {
            temperature: current.temperature_2m,
            rainfall: current.precipitation,
            windSpeed: current.wind_speed_10m,
            humidity: current.relative_humidity_2m,
            code: current.weather_code,
            name: name,
            time: new Date().toLocaleString()
        };

        // Display weather information
        displayWeather(weatherInfo);

        // Save weather information for offline access
        localStorage.setItem(
            "diemsWeather",
            JSON.stringify(weatherInfo)
        );

        lastUpdated.textContent = weatherInfo.time;
        dataStatus.textContent = "Latest data loaded";

    } catch (error) {

        console.error(error);

        loadCachedWeather();

        weatherDescription.textContent =
            "Unable to retrieve updated weather.";

        dataStatus.textContent = "Using saved data if available";
    }
}


// =====================================
// 6. DISPLAY WEATHER INFORMATION
// =====================================

function displayWeather(data) {

    temperature.textContent = `${data.temperature}°C`;
    rainfall.textContent = `${data.rainfall} mm`;
    windSpeed.textContent = `${data.windSpeed} km/h`;

    weatherDescription.textContent =
        getWeatherDescription(data.code);

    weatherLocation.textContent = data.name;

    if (data.humidity !== undefined) {
        weatherDescription.textContent +=
            ` | Humidity: ${data.humidity}%`;
    }
}


// Convert weather code into description
function getWeatherDescription(code) {

    const descriptions = {
        0: "Clear Sky",
        1: "Mainly Clear",
        2: "Partly Cloudy",
        3: "Overcast",
        45: "Foggy",
        48: "Depositing Rime Fog",
        51: "Light Drizzle",
        53: "Moderate Drizzle",
        55: "Dense Drizzle",
        61: "Slight Rain",
        63: "Moderate Rain",
        65: "Heavy Rain",
        71: "Slight Snow",
        73: "Moderate Snow",
        75: "Heavy Snow",
        80: "Rain Showers",
        81: "Moderate Rain Showers",
        82: "Violent Rain Showers",
        95: "Thunderstorm",
        96: "Thunderstorm with Hail",
        99: "Severe Thunderstorm with Hail"
    };

    return descriptions[code] || "Unknown Weather Condition";
}


// =====================================
// 7. GET USER'S CURRENT LOCATION
// =====================================

document.getElementById("locateBtn").addEventListener("click", function () {

    if (!navigator.geolocation) {
        locationStatus.textContent =
            "Geolocation is not supported by your browser.";
        return;
    }

    locationStatus.textContent = "Finding your location...";

    navigator.geolocation.getCurrentPosition(

        function (position) {

            const lat = position.coords.latitude;
            const lon = position.coords.longitude;

            selectLocation(lat, lon, "My Current Location");
        },

        function (error) {

            let message = "Unable to get your location.";

            if (error.code === error.PERMISSION_DENIED) {
                message = "Location permission was denied. Please allow location access.";
            } else if (error.code === error.POSITION_UNAVAILABLE) {
                message = "Your location is currently unavailable.";
            } else if (error.code === error.TIMEOUT) {
                message = "Location request timed out.";
            }

            locationStatus.textContent = message;
        },

        {
            enableHighAccuracy: true,
            timeout: 10000,
            maximumAge: 60000
        }
    );
});


// =====================================
// 8. SEARCH FOR A LOCATION
// =====================================

async function searchLocation() {

    const searchValue =
        document.getElementById("searchInput").value.trim();

    if (!searchValue) {
        alert("Please enter a location.");
        return;
    }

    if (!navigator.onLine) {
        alert("Location search requires an internet connection.");
        return;
    }

    const url =
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(searchValue)}`;

    try {

        const response = await fetch(url);

        if (!response.ok) {
            throw new Error("Search failed.");
        }

        const results = await response.json();

        if (results.length === 0) {
            alert("Location not found.");
            return;
        }

        const place = results[0];

        const lat = parseFloat(place.lat);
        const lon = parseFloat(place.lon);

        selectLocation(lat, lon, place.display_name);

    } catch (error) {

        console.error(error);
        alert("Unable to search for this location. Try again.");

    }
}

document.getElementById("searchBtn")
    .addEventListener("click", searchLocation);

document.getElementById("searchInput")
    .addEventListener("keydown", function(event) {

        if (event.key === "Enter") {
            searchLocation();
        }
    });


// =====================================
// 9. CLICK ANYWHERE ON THE MAP
// =====================================

map.on("click", function(event) {

    const lat = event.latlng.lat;
    const lon = event.latlng.lng;

    selectLocation(lat, lon, "Map Selected Location");

});


// =====================================
// 10. LOAD SAVED WEATHER DATA
// =====================================

function loadCachedWeather() {

    const savedWeather = localStorage.getItem("diemsWeather");

    if (savedWeather) {

        const data = JSON.parse(savedWeather);

        displayWeather(data);

        lastUpdated.textContent = data.time;
        dataStatus.textContent = "Showing previously saved data";

    } else {

        weatherDescription.textContent =
            "No saved weather information available.";

        dataStatus.textContent = "No saved data";
    }
}


// =====================================
// 11. RESTORE PREVIOUS LOCATION
// =====================================

function restoreLocation() {

    const savedLocation =
        localStorage.getItem("diemsLocation");

    if (savedLocation) {

        const location = JSON.parse(savedLocation);

        const { lat, lon, name } = location;

        if (
            Number.isFinite(lat) &&
            Number.isFinite(lon)
        ) {

            currentMarker = L.marker([lat, lon])
                .addTo(map)
                .bindPopup(name);

            map.setView([lat, lon], 13);

            coordinates.textContent =
                `${lat.toFixed(5)}, ${lon.toFixed(5)}`;

            locationStatus.textContent =
                `Last selected location: ${name}`;

            weatherLocation.textContent = name;

        }
    }
}


// =====================================
// 12. START SYSTEM
// =====================================

restoreLocation();
loadCachedWeather();

const savedLocation =
    localStorage.getItem("diemsLocation");

if (savedLocation && navigator.onLine) {

    const location = JSON.parse(savedLocation);

    getWeather(
        location.lat,
        location.lon,
        location.name
    );

} else if (!savedLocation) {

    // Default weather location
    getWeather(8.1577, 124.2260, "Northern Mindanao");

}
