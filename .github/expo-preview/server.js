// Made-up data for pictures of the app. node server.js <port> [folder of a web build]
// GET /shot?name=x takes a picture of the running iPhone simulator.
const http=require('http'),fs=require('fs'),path=require('path')
const D=JSON.parse(fs.readFileSync(__dirname+'/data.json')),[,,port,dir='.']=process.argv
const log=process.stdout
const now=new Date(),iso=(m)=>new Date(now-m*6e4).toISOString(),day=(n)=>new Date(+now+n*864e5).toISOString().slice(0,10)
const info=D['/api/cedar/info'],items=D['/api/admin/items'],appts=D['/api/admin/appointments'],mine=D['/api/customer/appointments']
Object.assign(info,{followerCount:128,ratingCount:12,ratingAverage:4.7,acceptsBookings:true,takesMessages:true,instagram:'cedar.barbers',publicWhatsApp:'+972500000000',businessTypeKey:'barber',postCount:4,latitude:32.8,longitude:35})
D['/api/admin/settings'].coverPhoto=null
Object.assign(D['/api/admin/settings'],{instagram:'cedar.barbers',publicWhatsApp:'+972500000000',chatbotInquiryEnabled:true})
{const P=D['/api/admin/schedule/presets'],u=P[0];P.push({...u,id:'eid1',name:'eid',isDefault:false,days:u.days.map(d=>({...d,isActive:true,startTime:'10:00',endTime:'16:00'}))})
D['/api/admin/schedule/preset-schedule']={schedule:{id:'ps1',presetId:'eid1',presetName:'eid',startDate:day(+(process.env.EID||1)),endDate:day(9),applied:false}}
Object.assign(D['/api/admin/settings'],{contactCodes:true,publicWhatsApp:null,instagram:null,city:'חיפה',latitude:32.8,longitude:35})}
D['/api/admin/appointments'].push({...appts[1],id:'t1',date:day(0),startTime:'16:00',endTime:'16:30',status:'CONFIRMED',pendingCancellationApproval:false,item:items[2],price:80,notes:'קצר בצדדים בבקשה'},{...appts[1],id:'t2',date:day(0),startTime:'17:30',endTime:'18:15',status:'CONFIRMED',pendingCancellationApproval:false,item:items[3],price:110,customer:{id:'c9',name:'דנה',familyName:'לוי',phone:'+972500000009'}})
mine.push({...mine[0],id:'m1',cancelToken:'m1',date:day(2),startTime:'11:30',endTime:'12:00',status:'CONFIRMED',item:{...items[2]},takesMessages:true})
// Over already: "did not come" and the private note. m2 is too close to cancel or move.
Object.assign(D['/api/admin/settings'],{cancelHoursBefore:null,postComments:true});info.cancelHoursBefore=24
appts.push({...appts.find(a=>a.id==='t2'),id:'t3',date:day(-3),startTime:'12:00',endTime:'12:45',status:'COMPLETED'})
mine.forEach(a=>Object.assign(a,{canChange:true,cancelHoursBefore:24}));mine.push({...mine.find(a=>a.id==='m1'),id:'m2',cancelToken:'m2',date:day(1),startTime:'09:00',endTime:'09:30',canChange:false})
const notes={c9:'אוהבת קצר מאחור. אלרגית לבושם.'};appts.forEach(a=>{a.noShow=false;Object.defineProperty(a,'ownerNotes',{enumerable:true,get:()=>notes[a.customer.id]??null})})
// Pictures of services: none, drawn ones, a photo.
;[items,info.items].forEach((l)=>l.forEach((x,i)=>x.photo=[null,'art:beard','art:scissors','/api/uploads/services/1.jpg'][i%4]))
const posts=[0,1,2,3].map((i)=>({id:'p'+i,isVideo:false,url:'/api/uploads/posts/x/'+i+'.jpg',coverUrl:null,caption:['תספורת חדשה לחג','לפני ואחרי','המספרה בבוקר',''][i],createdAt:iso(200+i*3000),pinned:i===0,likeCount:[12,3,0,7][i],liked:i===1,commentCount:[2,0,0,1][i],commentsOpen:i!==2}))
const feed=posts.map((p,i)=>({...p,businessSlug:i%2?'cedar':'happypaws',businessName:i%2?'Cedar Barbers':'Happy Paws',logo:null}))
const biz=[...D['/api/businesses/followed']]
if(!biz.some(b=>b.slug==='cedar'))biz.push({slug:'cedar',name:'Cedar Barbers',description:info.description,logo:null,language:'HE',isFollowed:true,businessTypeKey:'barber',city:'חיפה',ratingAverage:4.7,ratingCount:12,followerCount:128})
const others=[...biz,{...biz[0],slug:'glow',name:'סטודיו גלואו',description:'טיפולי פנים וציפורניים',businessTypeKey:'beauty-salon',city:'נתניה',isFollowed:false,ratingAverage:4.9,ratingCount:31,followerCount:212},{...biz[0],slug:'fixit',name:'מוסך הצפון',description:'טיפולים שוטפים לרכב',businessTypeKey:'auto',city:'עכו',isFollowed:false}]
const n=(id,kind,title,text,m,actions,more)=>({id,chatId:'cedar',name:'Cedar Barbers',logo:null,kind,title,text,createdAt:iso(m),isNew:m<100,appointmentId:'m1',url:null,over:false,actions,...more})
const cust=[{id:'251da8bb299741d9bb8aca475c579523',name:'Test',familyName:'Customer',phone:'+972500000002'},{id:'c9',name:'דנה',familyName:'לוי',phone:'+972500000009'},{id:'743a2d7c2b69419aa6d79388632d0a14',name:'Adam',familyName:'Cohen',phone:'+972500000003'}]
const slots=(len=30)=>{const r=[];for(let m=540;m<1080;m+=30){const f=(x)=>String(x/60|0).padStart(2,'0')+':'+String(x%60).padStart(2,'0');r.push({start:f(m),end:f(m+len),available:![600,630,780].includes(m)})}return r}
const msgs=(own)=>[{id:'1',fromOwner:false,text:own?'דנה מבקשת לדבר':'ביקשת לדבר',isRead:true,createdAt:iso(1500),attachment:null,notice:{kind:'talkAsked',title:'בקשה לדבר',appointmentId:null,actions:[],url:null,over:false}},{id:'2',fromOwner:true,text:'אפשר לדבר עכשיו.',isRead:true,createdAt:iso(1490),attachment:null,notice:{kind:'talkOpened',title:'השיחה נפתחה',appointmentId:null,actions:[],url:null,over:false}},{id:'3',fromOwner:false,text:'היי, יש מקום ביום חמישי אחרי 17:00?',isRead:true,createdAt:iso(60),attachment:null},{id:'4',fromOwner:true,text:'כן, ב-17:30 פנוי. לשמור לך?',isRead:true,createdAt:iso(55),attachment:null},{id:'5',fromOwner:false,text:'מעולה, תודה! מצרף תמונה',isRead:true,createdAt:iso(50),attachment:{id:'f1',fileName:'haircut.jpg',contentType:'image/jpeg'}},{id:'6',fromOwner:true,text:'',isRead:true,createdAt:iso(40),attachment:{id:'f2',fileName:'price-list.pdf',contentType:'application/pdf'}}]
const page=(own)=>({messages:msgs(own),hasOlder:false,talk:'open',mayAsk:true,...(own?{customer:cust[1],name:'דנה לוי',phone:cust[1].phone,customerId:'c9'}:{})})
const reviews=[{id:'r1',rating:5,comment:'שירות מעולה, ממליץ בחום',reviewerName:'דנה ל.',itemName:'Haircut',itemNameAr:'قصة شعر',itemNameHe:'תספורת',createdAt:iso(4000),ownerReply:'תודה רבה!',ownerRepliedAt:iso(3000)},{id:'r2',rating:4,comment:'Great cut, short wait.',reviewerName:'Adam C.',itemName:'Haircut',itemNameAr:'قصة شعر',itemNameHe:'תספורת',createdAt:iso(9000),ownerReply:null,ownerRepliedAt:null}]
const R=[
 [/^\/api\/uploads|\/attachments?\/|\/photo$/,null],
 [/customer\/appointments$/,(q)=>{const f=q.get('filter');return f==='upcoming'?mine.filter(a=>a.date>=day(0)&&/CONF|PEND/.test(a.status)):f==='past'?mine.filter(a=>a.date<day(0)||!/CONF|PEND/.test(a.status)):mine}],
 [/customer\/feed$/,()=>feed],[/customer\/notifications$/,()=>[n('n1','reminder','תזכורת לתור','מחר ב-11:30, תספורת',10,['coming','move','cancel']),n('n2','moved','התור הוזז','מיום שלישי ליום חמישי ב-11:30',80,['move','cancel']),n('n3','cancelled','התור בוטל','התור ביום ראשון בוטל',5000,['again'],{over:true})]],
 [/admin\/app-notifications$/,()=>[{...n('n0','comment','תגובה חדשה לפוסט','איזה יופי! כמה עולה?',5,[]),name:'דנה לוי',chatId:'a9',appointmentId:null,url:'/admin/posts?comments=p0'},{...n('n1','booked','תור חדש','דנה לוי קבעה תספורת וזקן, היום ב-17:30',10,[]),name:'דנה לוי',chatId:'a9',appointmentId:'t2'},{...n('n2','cancelAsked','בקשה לביטול','Adam Cohen רוצה לבטל את התור של מחר ב-10:00',90,['decide']),name:'Adam Cohen',chatId:'a3',appointmentId:'zz7'}]],
 [/unread-count$/,()=>({count:2+rung,notices:1+rung})],
 [/customer\/chats$/,()=>[{businessSlug:'cedar',businessName:'Cedar Barbers',logo:null,lastText:'כן, ב-17:30 פנוי. לשמור לך?',lastFromOwner:true,lastHasFile:false,lastAt:iso(55),unread:2,talk:'open'},{businessSlug:'happypaws',businessName:'Happy Paws',logo:null,lastText:'השיחה הסתיימה',lastFromOwner:true,lastHasFile:false,lastAt:iso(4000),unread:0,talk:'none'}]],
 [/admin\/app-chats$/,()=>[{accountId:'a9',name:'דנה לוי',phone:'+972500000009',customerId:'c9',lastText:'מבקשת לדבר',lastFromOwner:false,lastHasFile:false,lastAt:iso(20),unread:1,talk:'asked'},{accountId:'a3',name:'Adam Cohen',phone:'+972500000003',customerId:cust[2].id,lastText:'Thanks!',lastFromOwner:false,lastHasFile:false,lastAt:iso(400),unread:0,talk:'open'},...D['/api/admin/app-chats'].slice(0,3)]],
 [/for-customer/,()=>({accountId:'a9'})],
 [/customer\/chats\/[^/]+\/messages$/,()=>page(false)],[/admin\/app-chats\/[^/]+\/messages$/,()=>page(true)],
 [/api\/[^/]+\/info$/,(q,p)=>{const s=p.split('/')[2],b=others.find(x=>x.slug===s);return s==='cedar'?info:b&&{...info,...b,logo:null,openDates:info.openDates}}],
 [/posts\/[^/]+\/comments$/,()=>({open:true,hasMore:false,items:[{id:'c1',name:'דנה ל.',fromBusiness:false,text:'איזה יופי! כמה עולה?',createdAt:iso(5),mine:false,accountId:'a9',blocked:false}]})],
 [/businesses\/[^/]+\/posts$/,()=>posts],[/admin\/posts$/,()=>posts],
 [/businesses\/[^/]+\/reviews$/,()=>({rating:{count:12,average:4.7},reviews:{items:reviews,page:1,pageSize:10,total:2,hasMore:false}})],
 [/reviews\/eligibility/,()=>({canReview:true,alreadyReviewed:false,review:null})],
 [/businesses\/followed$/,()=>biz],[/businesses\/cities$/,()=>['חיפה','Tel Aviv','נתניה','עכו']],
 [/businesses\/search$/,(q)=>{const i=others.filter(b=>(!q.get('query')||b.name.toLowerCase().includes(q.get('query').toLowerCase()))&&(!q.get('businessTypeKey')||b.businessTypeKey===q.get('businessTypeKey')));return{items:i,page:1,hasMore:false,total:i.length}}],
 [/businesses\/near$/,()=>others.map((b,i)=>({business:b,distanceKm:.4+i*1.7,approximate:i===2,km:.4+i*1.7}))],
 [/businesses\/map$/,(q,p,body)=>({here:{name:'נתניה',nameEn:'Netanya',lat:32.33,lng:34.85},places:[{name:'נתניה',nameEn:'Netanya',lat:32.33,lng:34.85}],items:others.map((b,i)=>({business:b,km:Math.round((.4+i*1.7)*10)/10,approximate:i===2}))})],
 [/availability\/full$/,()=>({slots:slots(),isBlocked:false})],[/availability$/,()=>({slots:slots().filter(s=>s.available)})],
 [/admin\/appointments$/,(q)=>{const a=q.get('startDate'),b=q.get('endDate'),c=q.get('customerId'),f=q.get('filter'),s=q.get('status');return appts.filter(x=>(!a||x.date>=a)&&(!b||x.date<=b)&&(!c||x.customer.id===c)&&(!s||x.status===s)&&(f!=='today'||x.date===day(0))&&(f!=='upcoming'||x.date>=day(0)))}],
 [/admin\/appointments\/[^/]+\/waitlist$/,()=>[cust[0]]],
 [/admin\/appointments\/[^/]+$/,(q,p)=>appts.find(a=>a.id===p.split('/').pop())],
 [/api\/[^/]+\/appointments\/[^/]+$/,()=>({...mine.find(a=>a.id==='m1'),customer:{name:'דנה',familyName:'לוי',phone:'+972500000009'},business:{name:info.name,slug:'cedar',language:'HE',isRTL:true}})],
 [/customers\/search$/,()=>cust],
 [/admin\/customers$/,()=>cust.map((c,i)=>({...c,visits:7-i*2,lastVisit:day(-3-i),nextVisit:i?null:day(1),lastDate:day(-3-i),nextDate:i?null:day(1),accountId:'a9',upcoming:1,ownerNotes:notes[c.id]??null,noShows:appts.filter(a=>a.noShow&&a.customer.id===c.id).length}))],
 [/admin\/summary$/,(q)=>{const m=q.get('month'),now=day(0).slice(0,7);return m===now?{month:m,visits:46,cancelled:5,noShows:2,newCustomers:9,busiestDay:4,previousVisits:38}:{month:m,visits:m<'2026-06'?0:38,cancelled:0,noShows:0,newCustomers:0,busiestDay:m<'2026-06'?null:2,previousVisits:30}}],
 [/admin\/reviews$/,()=>reviews],
 [/admin\/recurring$/,()=>[{id:'s1',customer:cust[1],item:items[2],dayOfWeek:2,startTime:'10:00',notes:null,isActive:true,startDate:day(-30),endDate:null,createdAt:iso(9e4),nextOccurrenceDate:day(6),recentSkips:[{date:day(-1),reason:'Blocked'}]}]],
 [/support\/tickets$/,()=>[{id:'k1',reference:'T-1042',category:'Question',subject:'איך משנים שעות?',status:'Open',createdAt:iso(3000),updatedAt:iso(200),messages:[{id:'1',fromAdmin:false,text:'איך משנים שעות?',createdAt:iso(3000)},{id:'2',fromAdmin:true,text:'בעסק שלי, שעות עבודה.',createdAt:iso(200)}]}]],
 [/quick-replies$/,()=>[{id:'q1',title:'חניה',text:'יש חניה חינם מאחורי הבניין'}]],[/system-message$/,()=>({text:'התפריט שלנו: ...'})],
 [/admin\/ready-pictures$/,()=>[1,2,3].map((i)=>({id:'rp'+i,url:'/api/uploads/ready/'+i+'.jpg'}))],
 [/upcoming-appointments$/,()=>({count:2})],[/otp$/,()=>({devCode:'123456',sent:true})],[/auth\/verify$/,()=>({token:'x',customerId:'1',name:'Dana',familyName:'Levi',phone:'+972500000009'})],
]
const T={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.ttf':'font/ttf','.svg':'image/svg+xml','.json':'application/json','.ico':'image/x-icon','.wasm':'application/wasm','.woff2':'font/woff2'}
let next=null
// /ring: something new happened to both sides (taps-push.yaml).
let rung=0
http.createServer((req,res)=>{
 const u=new URL(req.url,'http://x'),p=decodeURIComponent(u.pathname)
 res.setHeader('Access-Control-Allow-Origin','*');res.setHeader('Access-Control-Allow-Headers','*, Authorization, Content-Type, X-Lang');res.setHeader('Access-Control-Allow-Methods','*, GET, POST, PATCH, PUT, DELETE');res.setHeader('Access-Control-Expose-Headers','*, x-total-count')
 if(req.method==='OPTIONS')return res.end()
 if(p==='/ring'){rung++;return res.end('{}')}
 if(p==='/next'){const to=u.searchParams.get('to');const say=to?{}:{to:next};next=to||null;return res.end(JSON.stringify(say))}
 if(p==='/shot'){require('child_process').execFile('xcrun',['simctl','io','booted','screenshot','--type=jpeg','shots/'+u.searchParams.get('name').replace(/[^a-z0-9-]/g,'')+'.jpg'],()=>res.end('{}'));return}
 if(p.startsWith('/api')){
  if(/\/api\/uploads|\/attachment|\/files?\//.test(p)){res.setHeader('Content-Type','image/jpeg');return fs.createReadStream(__dirname+'/'+(parseInt(p.match(/(\d+)\D*$/)?.[1]||'1')%4)+'.jpg').pipe(res)}
  const hit=(req.method==='GET'||/near|map|otp$|auth\/verify$/.test(p))&&R.find(([r,f])=>f&&r.test(p));let v=hit?hit[1](u.searchParams,p):req.method==='GET'?D[p]:{}
  if(v===undefined){log.write('MISSING '+req.method+' '+p+'\n');res.statusCode=404;v={error:'missing'}}
  if(p==='/api/admin/settings/cover')info.coverPhoto=D['/api/admin/settings'].coverPhoto=req.method==='POST'?'/api/uploads/covers/2.jpg':null
  const it=p.match(/^\/api\/admin\/items\/?([^/]*)(\/photo)?$/);if(it&&req.method!=='GET')v=items.find(x=>x.id===it[1])||{...items[0],id:'new'}
  let b='';req.on('data',c=>b+=c).on('end',()=>{if(req.method==='PATCH'&&p==='/api/admin/settings')Object.assign(D[p],JSON.parse(b));
   let m;if(req.method==='PUT'&&(m=p.match(/appointments\/([^/]+)\/no-show$/)))appts.find(a=>a.id===m[1]).noShow=JSON.parse(b).noShow
   if(req.method==='PUT'&&(m=p.match(/admin\/customers\/([^/]+)\/notes$/)))notes[m[1]]=JSON.parse(b).notes||null
   if(req.method==='POST'&&(m=p.match(/customer\/appointments\/([^/]+)\/cancel$/)))mine.find(a=>a.id===m[1]).status='CANCELLED'
   log.write(req.method+' '+req.url+' '+b.slice(0,400)+'\n');res.setHeader('Content-Type','application/json');res.setHeader('x-total-count',Array.isArray(v)?v.length:0);res.end(JSON.stringify(v))});return}
 let f=path.join(dir,p);if(!f.startsWith(path.resolve(dir))||!fs.existsSync(f)||fs.statSync(f).isDirectory())f=path.join(dir,'index.html')
 res.setHeader('Content-Type',T[path.extname(f)]||'application/octet-stream');fs.createReadStream(f).pipe(res)
}).listen(+port)
