// Labels, date names and WMO weather-code descriptions.
// All on-screen text is English. (Only the owner message at the bottom also has an Indonesian line.)
// Another language can be added as a new key here and selected with ?lang=xx.

export const STRINGS = {
  en: {
    days: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
    months: [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December',
    ],
    feels: 'FEELS LIKE',
    highLow: 'HIGH / LOW',
    rain: 'RAIN',
    wind: 'WIND',
    sunrise: 'SUNRISE',
    sunset: 'SUNSET',
    rainStrip: 'CHANCE OF RAIN BY HOUR',
    updated: 'Updated',
    today: 'TODAY',
    tomorrow: 'TOMORROW',
    calendar: 'CALENDAR',
    tasks: 'TASKS',
    allDay: 'All day',
    until: 'until',
    noEvents: 'No events',
    noMoreToday: 'No more events today',
    noTasks: 'All tasks done',
    more: '+{n} more',
    open: '{n} open',
    overdue: '{n}d overdue',
    dueToday: 'Today',
    dueTomorrow: 'Tomorrow',
    calOff: 'Calendar not set up',
    calError: 'Calendar could not load',
    calPartial: 'A calendar link failed: events may be missing',
    linkFailed: 'LINK FAILED',
    tasksOff: 'Tasks not set up',
    tasksError: 'Tasks could not load',
    monthsShort: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
    sunShort: 'Sun',
    noWeather: 'Weather unavailable',
    noWeatherHint: 'Could not reach the weather service',
    noWallpaper: 'No wallpapers yet',
    noWallpaperHint: 'Put .jpg or .png files in the wallpapers folder of the repo, then push to deploy.',
    kmh: 'km/h',
    wmo: {
      0: 'Clear', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Overcast',
      45: 'Fog', 48: 'Fog',
      51: 'Drizzle', 53: 'Drizzle', 55: 'Drizzle', 56: 'Freezing drizzle', 57: 'Freezing drizzle',
      61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Freezing rain',
      71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains',
      80: 'Showers', 81: 'Showers', 82: 'Heavy showers',
      85: 'Snow showers', 86: 'Snow showers',
      95: 'Thunderstorm', 96: 'Thunderstorm', 99: 'Thunderstorm',
    },
  },
};

export function getStrings(lang) {
  return STRINGS[lang] || STRINGS.en;
}

// Icon category for a WMO weather code.
export function iconKind(code, isDay) {
  if (code === 0 || code === 1) return isDay === 0 ? 'moon' : 'sun';
  if (code === 2) return 'partly';
  if (code === 3) return 'cloud';
  if (code === 45 || code === 48) return 'fog';
  if ((code >= 51 && code <= 57)) return 'drizzle';
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if (code >= 95) return 'storm';
  return 'cloud';
}

export function fmt(template, n) {
  return String(template).replace('{n}', String(n));
}
