// JMA API Endpoints
const AREA_URL = 'https://www.jma.go.jp/bosai/common/const/area.json';
const WARNING_BASE_URL = 'https://www.jma.go.jp/bosai/warning/data/warning/';

// State
let state = {
    selectedPref: localStorage.getItem('selectedPref') || '160000',
    selectedCity: localStorage.getItem('selectedCity') || '1620111',
    selectedPrefName: localStorage.getItem('selectedPrefName') || '富山県',
    selectedCityName: localStorage.getItem('selectedCityName') || '富山市',
    areas: null,
    warnings: null,
    map: null,
    marker: null
};

// Major coordinates mapping
const COORDS = {
    '160000': [36.6959, 137.2137], // 富山県
    '130000': [35.6812, 139.7671], // 東京都
    // Add more if needed
};

// Fog Warning Code in JMA (usually "10" for 濃霧注意報)
const FOG_WARNING_CODE = '10';

// Initialize App
async function init() {
    // Register Service Worker
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('./sw.js');
    }

    setupEventListeners();
    initMap();
    await fetchAreas();
    populatePrefSelect();

    if (state.selectedPref) {
        await updateData();
    } else {
        openSettings();
    }

    // Auto update every 15 minutes
    setInterval(updateData, 15 * 60 * 1000);
}

// Map Functions
function initMap() {
    const defaultCoords = COORDS[state.selectedPref] || [36.6959, 137.2137];
    state.map = L.map('map', {
        zoomControl: false,
        attributionControl: false
    }).setView(defaultCoords, 9);

    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
        maxZoom: 19
    }).addTo(state.map);
}

let markers = [];

function updateMapAll(warningCities, isFogWarning) {
    if (!state.map) return;
    
    // Clear old markers
    markers.forEach(m => state.map.removeLayer(m));
    markers = [];

    // Set view to prefecture center
    const center = COORDS[state.selectedPref] || [36.6959, 137.2137];
    state.map.setView(center, 9);

    if (isFogWarning) {
        warningCities.forEach(city => {
            // In a real app, we would use city-specific coords
            // For now, we add a slight randomized spread around the center for visualization
            const offsetLat = (Math.random() - 0.5) * 0.1;
            const offsetLon = (Math.random() - 0.5) * 0.1;
            const cityPos = [center[0] + offsetLat, center[1] + offsetLon];

            const marker = L.circleMarker(cityPos, {
                radius: 10,
                fillColor: '#f1c40f',
                color: '#fff',
                weight: 2,
                opacity: 1,
                fillOpacity: 0.8
            }).addTo(state.map);
            
            marker.bindPopup(`<b>${city.name}</b><br>${city.warningName}`);
            markers.push(marker);
        });
    } else {
        // Just show state center
        const marker = L.circleMarker(center, {
            radius: 8,
            fillColor: '#3498db',
            color: '#fff',
            weight: 2,
            opacity: 1,
            fillOpacity: 0.8
        }).addTo(state.map);
        markers.push(marker);
    }
}

// Data Fetching
async function fetchAreas() {
    try {
        const response = await fetch(AREA_URL);
        state.areas = await response.json();
    } catch (error) {
        console.error('Failed to fetch areas:', error);
        updateStatusText('地域情報の取得に失敗しました。');
    }
}

async function updateData() {
    if (!state.selectedPref) return;

    showLoading();
    try {
        const response = await fetch(`${WARNING_BASE_URL}${state.selectedPref}.json`);
        if (!response.ok) throw new Error('Network response was not ok');
        const data = await response.json();
        state.warnings = data;
        processWarnings();
    } catch (error) {
        console.error('Failed to fetch warnings:', error);
        updateStatusText('最新情報の取得に失敗しました。');
    }
}

function processWarnings() {
    if (!state.warnings || !state.selectedPref) return;

    // Monitor ALL areas within the prefecture
    // data.areaTypes[1] contains city-level warnings (Class20)
    const allAreaWarnings = state.warnings.areaTypes?.[1]?.areas || [];
    
    let warningCities = [];
    
    allAreaWarnings.forEach(area => {
        const fogWarning = area.warnings?.find(w => 
            w.code === FOG_WARNING_CODE || 
            w.name?.includes('濃霧')
        );
        
        if (fogWarning && fogWarning.status !== '' && fogWarning.status !== '解除') {
            // Find city name from code
            const cityName = state.areas.class20s[area.code]?.name || '不明な地域';
            warningCities.push({
                code: area.code,
                name: cityName,
                warningName: fogWarning.name || '濃霧注意報'
            });
        }
    });

    const isFogWarning = warningCities.length > 0;
    let warningText = isFogWarning 
        ? `【発表中】${warningCities.length}地点で濃霧注意報`
        : '濃霧注意報は発表されていません';

    updateUI(isFogWarning, warningText, warningCities);
    
    // Update Map with all warning cities
    updateMapAll(warningCities, isFogWarning);
}

// UI Updates
function updateUI(isWarning, text, warningCities = []) {
    const statusIcon = document.getElementById('status-icon');
    const statusText = document.getElementById('status-text');
    const areaName = document.getElementById('current-area-name');
    const updateTime = document.getElementById('update-time');
    const detailsCard = document.getElementById('details-card');
    const warningDetails = document.getElementById('warning-details');

    statusIcon.className = isWarning ? 'icon-fog-on' : 'icon-fog-off';
    statusText.innerText = text;
    statusText.style.color = isWarning ? 'var(--warning-color)' : 'var(--text-main)';
    areaName.innerText = `${state.selectedPrefName}全域`;
    
    // Detailed timestamp
    const now = new Date();
    const timeStr = `${now.getMonth() + 1}/${now.getDate()} ${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}:${now.getSeconds().toString().padStart(2, '0')}`;
    updateTime.innerText = `${timeStr} 取得`;

    if (isWarning) {
        detailsCard.classList.remove('hidden');
        warningDetails.innerHTML = warningCities.map(city => 
            `<div class="warning-item"><strong>${city.name}</strong>: ${city.warningName}</div>`
        ).join('');
        
        // Show notification for the first time or if count changes
        sendNotification(state.selectedPrefName, `${warningCities.length}箇所の市区町村で濃霧注意報が発表されています。`);
    } else {
        detailsCard.classList.add('hidden');
    }
}

function updateStatusText(text) {
    document.getElementById('status-text').innerText = text;
}

function showLoading() {
    document.getElementById('status-text').innerText = '最新情報を取得中...';
}

// Settings Modal Logic
function openSettings() {
    document.getElementById('settings-modal').classList.remove('hidden');
}

function closeSettings() {
    document.getElementById('settings-modal').classList.add('hidden');
}

function populatePrefSelect() {
    const select = document.getElementById('pref-select');
    if (!state.areas) return;

    // Prefectures are in centers (010000, etc)
    Object.entries(state.areas.offices).forEach(([code, office]) => {
        const option = document.createElement('option');
        option.value = code;
        option.textContent = office.name;
        if (code === state.selectedPref) option.selected = true;
        select.appendChild(option);
    });

    if (state.selectedPref) populateCitySelect(state.selectedPref);
}

function populateCitySelect(prefCode) {
    const select = document.getElementById('city-select');
    select.innerHTML = '<option value="">市区町村を選択してください</option>';
    select.disabled = false;

    const office = state.areas.offices[prefCode];
    if (!office) return;

    // Traverse: Office -> Class10 -> (Class15) -> Class20
    office.children.forEach(class10Code => {
        const class10 = state.areas.class10s[class10Code];
        if (!class10) return;

        class10.children.forEach(code => {
            // Check if this child is a Class15 or Class20
            if (state.areas.class20s[code]) {
                // Directly a Class20 (e.g. 7-digit code)
                addCityOption(select, code, state.areas.class20s[code].name);
            } else if (state.areas.class15s && state.areas.class15s[code]) {
                // It's a Class15, go one level deeper
                const class15 = state.areas.class15s[code];
                class15.children.forEach(class20Code => {
                    if (state.areas.class20s[class20Code]) {
                        addCityOption(select, class20Code, state.areas.class20s[class20Code].name);
                    }
                });
            } else {
                // In some cases, class10 children refer to class20 keys elsewhere
                // Search all class20s that have this code as parent
                Object.entries(state.areas.class20s).forEach(([c20Code, c20]) => {
                    if (c20.parent === code) {
                        addCityOption(select, c20Code, c20.name);
                    }
                });
            }
        });
    });
}

function addCityOption(select, code, name) {
    // Only add if not already present
    if ([...select.options].some(opt => opt.value === code)) return;
    
    const option = document.createElement('option');
    option.value = code;
    option.textContent = name;
    if (code === state.selectedCity) option.selected = true;
    select.appendChild(option);
}

function setupEventListeners() {
    document.getElementById('settings-btn').addEventListener('click', openSettings);
    document.getElementById('close-settings').addEventListener('click', closeSettings);
    
    document.getElementById('pref-select').addEventListener('change', (e) => {
        populateCitySelect(e.target.value);
    });

    document.getElementById('save-settings').addEventListener('click', () => {
        const prefSelect = document.getElementById('pref-select');
        const citySelect = document.getElementById('city-select');

        if (!prefSelect.value || !citySelect.value) {
            alert('都道府県と市区町村を選択してください。');
            return;
        }

        state.selectedPref = prefSelect.value;
        state.selectedCity = citySelect.value;
        state.selectedPrefName = prefSelect.options[prefSelect.selectedIndex].text;
        state.selectedCityName = citySelect.options[citySelect.selectedIndex].text;

        localStorage.setItem('selectedPref', state.selectedPref);
        localStorage.setItem('selectedCity', state.selectedCity);
        localStorage.setItem('selectedPrefName', state.selectedPrefName);
        localStorage.setItem('selectedCityName', state.selectedCityName);

        closeSettings();
        requestNotificationPermission();
        updateData();
    });
}

// Notification Logic
function requestNotificationPermission() {
    if ('Notification' in window) {
        Notification.requestPermission();
    }
}

function sendNotification(title, body) {
    if ('Notification' in window && Notification.permission === 'granted') {
        new Notification(title, {
            body: body,
            icon: '/icons/icon-192x192.png'
        });
    }
}

// Start App
init();
