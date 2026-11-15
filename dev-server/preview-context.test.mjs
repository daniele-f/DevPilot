import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startLocalServer } from './server.mjs';

test('preview identity describes its source card and is absent from the main workspace', async t => {
  const contexts = [null,
    { cardNumber:10000057, cardTitle:'Card A <draft>', mainUrl:'http://127.0.0.1:4200' },
    { cardNumber:10000058, cardTitle:'Card B', mainUrl:'http://100.66.101.70:4200' },
  ];
  for (const previewContext of contexts) {
    const api=await startLocalServer({port:0,databasePath:':memory:',previewContext});
    t.after(()=>api.close());
    const headers={'X-DevPilot-Local':'1','Content-Type':'application/json'};
    const denied=await fetch(api.url+'/api/preview-context',{headers});
    assert.equal(denied.status,401);
    const login=await fetch(api.url+'/api/auth/login',{method:'POST',headers,body:JSON.stringify({username:'dev',password:'dev'})});
    headers.Cookie=login.headers.get('set-cookie').split(';')[0];
    const response=await fetch(api.url+'/api/preview-context',{headers});
    assert.equal(response.status,200);
    assert.deepEqual(await response.json(),previewContext);
  }
});
