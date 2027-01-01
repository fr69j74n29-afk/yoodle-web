// Where chats are opened from: Activity, Messages, a notification or link, or anywhere else (admin.html → WHERE CHATS ARE OPENED).
// Part of the app's main code. Classic script, same global scope as the other js/ files: see js/README.md. Prefix cs.
//
//  * Daily totals only (Rhea, 29 Dec 2026): log_chat_open() adds 1 to today's number for that place. Who opened it, which chat and what it
//    says are never saved.
//  * Job chats, private chats and groups. Not Yoodi, Contact support or the Yoodle team: those are never in Activity.
//  * The same chat from the same place again within 10 minutes counts once (remembered in this tab only).
//  * Called by openChat() (js/chat.js) and ncOpen() (js/new-chats.js). from = 'link' when a notification or link opened it: those go to
//    the Messages tab first, so the tab on screen would be the wrong answer.

const CS_AGAIN=10*60*1000;
let CS_SEEN={};
function csView(){return{'app-myjobs':'activity','app-messages':'messages'}[document.querySelector('.app-view.active')?.id]||'other';}
function csLog(key,from){
  if(!me||!key)return;
  const src=from||csView(),k=src+'|'+key,now=Date.now();
  if(now-(CS_SEEN[k]||0)<CS_AGAIN)return;
  CS_SEEN[k]=now;
  fireRpc('log_chat_open',{p_src:src}); // js/analytics.js: never blocks the chat
}
