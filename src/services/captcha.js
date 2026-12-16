const crypto = require('crypto');

const FA_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
function toFa(n) {
  return String(n).replace(/[0-9]/g, (d) => FA_DIGITS[d]);
}

// یک عبارت ریاضی ساده تصادفی می‌سازد و به همراه پاسخش برمی‌گرداند
function generateChallenge() {
  const a = crypto.randomInt(1, 20);
  const b = crypto.randomInt(1, 20);
  const ops = ['+', '-', '×'];
  const op = ops[crypto.randomInt(0, ops.length)];
  let answer;
  if (op === '+') answer = a + b;
  else if (op === '-') answer = a - b;
  else answer = a * b;
  const text = `${toFa(a)} ${op} ${toFa(b)} = ?`;
  return { text, answer };
}

// رندر عبارت به‌صورت SVG با کمی چرخش/جابه‌جایی تصادفی هر کاراکتر (ضدِ OCR ساده)
function renderSVG(text) {
  const width = 180;
  const height = 60;
  let chars = '';
  const chunk = 100 / (text.length + 1);
  [...text].forEach((ch, i) => {
    const x = 10 + i * (width - 20) / text.length;
    const y = 38 + (crypto.randomInt(-6, 7));
    const rotate = crypto.randomInt(-18, 19);
    const size = crypto.randomInt(22, 28);
    const gray = crypto.randomInt(210, 245);
    chars += `<text x="${x}" y="${y}" font-size="${size}" font-family="monospace" font-weight="bold"
      fill="rgb(${gray},${gray - 40},20)" transform="rotate(${rotate} ${x} ${y})">${ch}</text>`;
  });

  let noiseLines = '';
  for (let i = 0; i < 5; i++) {
    const x1 = crypto.randomInt(0, width);
    const y1 = crypto.randomInt(0, height);
    const x2 = crypto.randomInt(0, width);
    const y2 = crypto.randomInt(0, height);
    noiseLines += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="rgba(255,215,0,0.25)" stroke-width="1"/>`;
  }
  let noiseDots = '';
  for (let i = 0; i < 40; i++) {
    noiseDots += `<circle cx="${crypto.randomInt(0, width)}" cy="${crypto.randomInt(0, height)}" r="1" fill="rgba(255,255,255,0.15)"/>`;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <rect width="${width}" height="${height}" fill="#14130a"/>
    ${noiseDots}
    ${noiseLines}
    ${chars}
  </svg>`;
}

module.exports = { generateChallenge, renderSVG };
