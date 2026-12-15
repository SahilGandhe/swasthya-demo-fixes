// Development mail sink: a tiny SMTP server that accepts any message and writes it to
// data/mail-sink/<timestamp>.eml. Use it to see exactly what the app sends without touching a real
// mailbox:
//
//   node scripts/dev-mail-sink.mjs 2525 &
//   SMTP_HOST=127.0.0.1 SMTP_PORT=2525 SMTP_SECURE=false SMTP_USER=dev SMTP_PASS=dev npm run dev
//
// It accepts AUTH PLAIN and AUTH LOGIN with any credentials, because it never delivers anything.
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';

const port = Number(process.argv[2] || 2525);
const outDir = path.resolve(process.cwd(), 'data', 'mail-sink');
fs.mkdirSync(outDir, { recursive: true });

let counter = 0;

const server = net.createServer((socket) => {
  let buffer = '';
  let inData = false;
  let data = '';
  let authStep = 0;

  const write = (line) => socket.write(`${line}\r\n`);
  write('220 swasthya-dev-mail-sink ESMTP');

  socket.on('data', (chunk) => {
    buffer += chunk.toString('utf8');
    let idx;
    while ((idx = buffer.indexOf('\r\n')) >= 0) {
      const line = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);

      if (inData) {
        if (line === '.') {
          inData = false;
          counter += 1;
          const file = path.join(outDir, `${Date.now()}-${counter}.eml`);
          fs.writeFileSync(file, data);
          const subject = /^Subject:\s*(.*)$/im.exec(data)?.[1] ?? '(no subject)';
          const to = /^To:\s*(.*)$/im.exec(data)?.[1] ?? '(no recipient)';
          console.log(`[sink] stored ${path.basename(file)} | to ${to} | ${subject} | ${data.length} bytes`);
          data = '';
          write('250 2.0.0 Ok: queued');
        } else {
          data += `${line.startsWith('..') ? line.slice(1) : line}\r\n`;
        }
        continue;
      }

      const upper = line.toUpperCase();
      if (authStep === 1) { authStep = 2; write('334 UGFzc3dvcmQ6'); continue; }
      if (authStep === 2) { authStep = 0; write('235 2.7.0 Authentication successful'); continue; }
      if (upper.startsWith('EHLO') || upper.startsWith('HELO')) {
        write('250-swasthya-dev-mail-sink');
        write('250-AUTH PLAIN LOGIN');
        write('250-8BITMIME');
        write('250-SIZE 52428800');
        write('250 OK');
      } else if (upper.startsWith('AUTH LOGIN')) {
        authStep = 1;
        write('334 VXNlcm5hbWU6');
      } else if (upper.startsWith('AUTH PLAIN')) {
        write('235 2.7.0 Authentication successful');
      } else if (upper.startsWith('MAIL FROM')) {
        write('250 2.1.0 Ok');
      } else if (upper.startsWith('RCPT TO')) {
        write('250 2.1.5 Ok');
      } else if (upper === 'DATA') {
        inData = true;
        write('354 End data with <CR><LF>.<CR><LF>');
      } else if (upper === 'RSET') {
        write('250 2.0.0 Ok');
      } else if (upper === 'NOOP') {
        write('250 2.0.0 Ok');
      } else if (upper === 'QUIT') {
        write('221 2.0.0 Bye');
        socket.end();
      } else {
        write('250 2.0.0 Ok');
      }
    }
  });
  socket.on('error', () => {});
});

server.listen(port, '127.0.0.1', () => console.log(`[sink] listening on 127.0.0.1:${port}, writing to ${outDir}`));
