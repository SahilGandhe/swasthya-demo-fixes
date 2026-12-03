// Starts the server against a fake Brevo endpoint and checks the verification mail it sends. Run from the repo root: node scripts/email-provider-tests.mjs
import http from 'node:http'; import {spawn} from 'node:child_process';
const got=[]; const mock=http.createServer((q,r)=>{let b='';q.on('data',d=>b+=d);q.on('end',()=>{got.push({key:q.headers['api-key'],b:JSON.parse(b)});r.writeHead(201);r.end('{}')})}).listen(3199);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const s=spawn('npx',['tsx','server.ts'],{cwd:process.cwd(),env:{...process.env,PORT:'3100',NODE_ENV:'development',BREVO_API_KEY:'test-key',BREVO_API_URL:'http://localhost:3199/v3/smtp/email',EMAIL_FROM:'SWASTHYA <sender@example.com>',APP_URL:'https://live.example',ADMIN_BOOTSTRAP_EMAIL:'a@test.local',ADMIN_BOOTSTRAP_PASSWORD:'AdminPass-12345!'},stdio:'ignore'});
for(let i=0;i<30;i++){try{await fetch('http://localhost:3100/api/health');break}catch{await sleep(1000)}}
const r=await fetch('http://localhost:3100/api/auth/register',{method:'POST',headers:{'Content-Type':'application/json','X-Requested-With':'swasthya-web'},body:JSON.stringify({full_name:'Mail Test',email:'mailtest@example.com',password:'Correct-Horse-91',date_of_birth:'1990-04-02',gender:'Female',blood_group:'O+',govt_id_type:'pan',govt_id_number:'ABCDE1234F',id_consent:true})});
await sleep(1500);
console.log('register',r.status,'mails',got.length,got[0]&&{key:got[0].key,from:got[0].b.sender,to:got[0].b.to,subj:got[0].b.subject,link:/https:\/\/live\.example\/verify-email\?token=/.test(got[0].b.textContent)});
s.kill(); mock.close(); process.exit(0);
