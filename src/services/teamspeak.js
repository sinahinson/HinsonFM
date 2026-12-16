const net = require('net');

const TS_HOST = process.env.TS_HOST;
const TS_PORT = Number(process.env.TS_PORT || 6169);
const TS_USER = process.env.TS_USER;
const TS_PASS = process.env.TS_PASS;
const TS_SERVER_PORT = Number(process.env.TS_SERVER_PORT || 6837);

/**
 * پورت مستقیم addRankToUser از panel.php.
 * پروتکل ServerQuery تیم‌اسپیک متنی/telnet است، پس با یک سوکت خام همون دستورات رو می‌فرستیم.
 * توجه: این بخش دقیقاً مطابق نسخه PHP پیاده شده اما روی سرور واقعی تست نشده است.
 */
function addRankToUser(cldbid, rankId, timeoutMs = 5000) {
  return new Promise((resolve) => {
    let buffer = '';
    let stage = 'connect'; // connect -> login -> use -> addgroup -> done
    let finished = false;

    const socket = net.createConnection({ host: TS_HOST, port: TS_PORT });

    const done = (result) => {
      if (finished) return;
      finished = true;
      try {
        socket.write('quit\n');
      } catch (e) {
        /* ignore */
      }
      socket.destroy();
      resolve(result);
    };

    socket.setTimeout(timeoutMs);

    socket.on('timeout', () => done({ success: false, message: 'اتصال به سرور تیم‌اسپیک با تایم‌اوت مواجه شد' }));
    socket.on('error', (err) => done({ success: false, message: `خطا در اتصال: ${err.message}` }));

    socket.on('connect', () => {
      stage = 'login';
      socket.write(`login ${TS_USER} ${TS_PASS}\n`);
    });

    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      const lines = buffer.split('\n');
      buffer = lines.pop(); // نگه‌داشتن باقیمانده ناقص برای دفعه بعد

      for (const line of lines) {
        if (stage === 'login' && line.includes('error id=0')) {
          stage = 'use';
          socket.write(`use port=${TS_SERVER_PORT}\n`);
        } else if (stage === 'use' && line.includes('error id=')) {
          stage = 'addgroup';
          socket.write(`servergroupaddclient sgid=${rankId} cldbid=${cldbid}\n`);
        } else if (stage === 'addgroup') {
          if (line.includes('error id=0')) {
            done({ success: true, message: 'رنک با موفقیت اهدا شد' });
            return;
          }
          if (line.includes('error id=531')) {
            done({ success: true, message: 'کاربر از قبل این رنک را داشت' });
            return;
          }
          if (line.includes('error id=') && !line.includes('error id=0')) {
            done({ success: false, message: `خطای سرور: ${line.trim()}` });
            return;
          }
        }
      }
    });

    socket.on('close', () => {
      if (!finished) done({ success: false, message: 'اتصال بدون پاسخ کامل بسته شد' });
    });
  });
}

module.exports = { addRankToUser };
