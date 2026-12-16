const axios = require('axios');

const TOKEN = process.env.BALE_API_TOKEN;
const API_URL = `https://tapi.bale.ai/bot${TOKEN}/sendMessage`;

const ADMIN_CHAT_IDS = (process.env.ADMIN_CHAT_IDS || process.env.BALE_ADMIN_ID || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

async function sendMessage(chatId, text, parseMode = 'HTML') {
  try {
    const res = await axios.post(
      API_URL,
      { chat_id: chatId, text, parse_mode: parseMode },
      { timeout: 10000 }
    );
    return { success: !!(res.data && res.data.ok), response: res.data };
  } catch (err) {
    console.error('Bale API Error:', err.response ? err.response.data : err.message);
    return { success: false, response: null };
  }
}

async function sendToAdmins(text, parseMode = 'Markdown') {
  const results = {};
  for (const chatId of ADMIN_CHAT_IDS) {
    results[chatId] = await sendMessage(chatId, text, parseMode);
  }
  return results;
}

module.exports = { sendMessage, sendToAdmins, ADMIN_CHAT_IDS };
