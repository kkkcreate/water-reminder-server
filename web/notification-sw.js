self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 if(event.action==='dismiss')return;
 event.waitUntil((async()=>{
  const pages=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  const page=pages.find(client=>new URL(client.url).origin===self.location.origin&&!new URL(client.url).pathname.startsWith('/admin'));
  if(page){await page.focus();page.postMessage({type:'qingyin-open-today'});}else await self.clients.openWindow('/?page=today');
 })());
});
