const fs = require('fs');

// Read the JSON file
const jsonKey = fs.readFileSync('./serviceAccountKey.json', 'utf8');

// Convert to base64
const base64Key = Buffer.from(jsonKey).toString('base64');

console.log(base64Key);