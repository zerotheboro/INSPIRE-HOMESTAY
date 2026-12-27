import { env } from "cloudflare:workers";
import { activeBookingSql,bookingOverlapSql,db,noBlockOverlapSql,settings,reply } from "@/lib/server-inspire";
import {period,vietnamNow,plans,initialBlocks,holdMinutes,canBookPlan,breakfastItems} from "@/lib/inspire";
import {TURNOVER_BUFFER_MINUTES} from "@/lib/policies";
const MAX=5*1024*1024;
const activeSql=activeBookingSql("other");
const lockSql=noBlockOverlapSql("?","?","?");
function validToken(token:unknown):token is string {return typeof token==="string"&&/^[0-9a-f-]{36}$/.test(token)}
async function hashToken(token:string){return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token))),b=>b.toString(16).padStart(2,"0")).join("")}
async function getImage(file:FormDataEntryValue|null){
 if(!(file instanceof File)||file.size<12||file.size>MAX)throw Error("Mỗi ảnh phải là JPG, PNG hoặc WebP và tối đa 5 MB.");
 const buf=await file.arrayBuffer(),a=new Uint8Array(buf);
 const jpg=a[0]===255&&a[1]===216&&a[2]===255&&a[a.length-2]===255&&a[a.length-1]===217;
 const png=a[0]===137&&a[1]===80&&a[2]===78&&a[3]===71&&a[4]===13&&a[5]===10&&a[6]===26&&a[7]===10;
 const webp=String.fromCharCode(...a.slice(0,4))==="RIFF"&&String.fromCharCode(...a.slice(8,12))==="WEBP";
 if(!jpg&&!png&&!webp)throw Error("Chỉ nhận ảnh JPG, PNG hoặc WebP hợp lệ.");
 return {buf,type:jpg?"image/jpeg":png?"image/png":"image/webp"};
}
async function finish(req:Request){
 if(Number(req.headers.get("Content-Length")||0)>2*MAX+25000)return reply({error:"Dung lượng ảnh vượt giới hạn."},413);
 const form=await req.formData();const id=String(form.get("id")??""),token=form.get("token");
 const name=String(form.get("name")??"").trim().slice(0,100),phone=String(form.get("phone")??"").trim().slice(0,50);
 if(!/^INS-[0-9A-F]{8}$/.test(id)||!validToken(token)||!name||phone.replace(/\D/g,"").length<8||form.get("consent")!=="yes")return reply({error:"Vui lòng điền họ tên, số điện thoại và đồng ý cung cấp tài liệu."},400);
 const hash=await hashToken(token);
 const already=await db().prepare("SELECT id,status FROM bookings WHERE id=? AND status IN ('pending','confirmed') AND json_extract(data,'$.completionTokenHash')=?").bind(id,hash).first<{id:string;status:string}>();if(already)return reply({id,status:already.status},200);
 const row=await db().prepare("SELECT * FROM bookings WHERE id=? AND status='holding' AND json_extract(data,'$.holdTokenHash')=? AND json_extract(data,'$.holdExpires')>?").bind(id,hash,new Date().toISOString()).first<{data:string}>();
 if(!row)return reply({error:"Phiên giữ phòng hết hạn hoặc không hợp lệ. Nếu đã chuyển khoản, vui lòng liên hệ Inspire trước khi thanh toán lại."},409);
 let cccd,receipt;try{cccd=await getImage(form.get("cccd"));receipt=await getImage(form.get("receipt"))}catch(e){return reply({error:(e as Error).message},400)}
 if(!env.BUCKET)return reply({error:"Kho tài liệu chưa sẵn sàng. Vui lòng liên hệ Inspire nếu đã chuyển khoản."},503);
 const suffix=crypto.randomUUID(),a="private-booking/"+id+"/"+suffix+"/cccd",b="private-booking/"+id+"/"+suffix+"/receipt";
 try{
  await Promise.all([env.BUCKET.put(a,cccd.buf,{httpMetadata:{contentType:cccd.type}}),env.BUCKET.put(b,receipt.buf,{httpMetadata:{contentType:receipt.type}})]);
  const old=JSON.parse(row.data) as Record<string,unknown>;
  const rest=Object.fromEntries(Object.entries(old).filter(([k])=>k!=="holdTokenHash"&&k!=="holdExpires"));
  const finishNow=new Date().toISOString();
  const data={...rest,name,phone,completionTokenHash:hash,documents:{cccd:a,receipt:b},payment:"review",submittedAt:finishNow};
  const res=await db().prepare("UPDATE bookings SET status='pending',data=? WHERE id=? AND status='holding' AND json_extract(data,'$.holdTokenHash')=? AND json_extract(data,'$.holdExpires')>? AND (room IS NULL OR (NOT EXISTS (SELECT 1 FROM bookings other WHERE other.id<>bookings.id AND other.room=bookings.room AND "+activeSql+" AND "+bookingOverlapSql("other.start","other.end","bookings.end","bookings.start")+") AND "+noBlockOverlapSql("bookings.room","bookings.end","bookings.start")+"))").bind(JSON.stringify(data),id,hash,finishNow,finishNow,JSON.stringify(initialBlocks)).run();
  if(!res.meta.changes){
   await env.BUCKET.delete([a,b]);
   const done=await db().prepare("SELECT id,status FROM bookings WHERE id=? AND status IN ('pending','confirmed') AND json_extract(data,'$.completionTokenHash')=?").bind(id,hash).first<{id:string;status:string}>();
   if(done)return reply({id,status:done.status},200);
   return reply({error:"Phiên giữ phòng đã hết hạn hoặc không còn khả dụng. Nếu đã chuyển khoản, liên hệ Inspire trước khi chuyển thêm."},409);
  }
  return reply({id,status:"pending"},201);
 }catch{try{await env.BUCKET.delete([a,b])}catch{}return reply({error:"Chưa lưu được tài liệu. Không chuyển khoản lại; liên hệ Inspire nếu cần."},500)}
}
export async function POST(req:Request){try{
 if(req.headers.get("content-type")?.startsWith("multipart/form-data"))return await finish(req);
 const b=(await req.json()) as {action?:string;id?:string;token?:unknown;name?:unknown;phone?:unknown;note?:unknown;room?:unknown;date?:unknown;time?:unknown;plan?:unknown;guests?:unknown;extras?:Record<string,unknown>;breakfast?:Record<string,unknown>;bbqRequested?:unknown};const now=new Date().toISOString();
 if(b.action==="release"){
  if(!validToken(b.token))return reply({error:"Phiên không hợp lệ."},400);
  await db().prepare("UPDATE bookings SET status='cancelled' WHERE id=? AND status='holding' AND json_extract(data,'$.holdTokenHash')=?").bind(String(b.id),await hashToken(b.token)).run();return reply({ok:true});
 }
 const name=String(b.name??"").trim().slice(0,100),phone=String(b.phone??"").trim().slice(0,50),note=String(b.note??"").slice(0,1200);
 if(!name||phone.replace(/\D/g,"").length<8)return reply({error:"Vui lòng nhập họ tên và số điện thoại hợp lệ."},400);
 const cfg=await settings();const serviceOnly=b.room==null;const room=cfg.rooms.find(r=>r.id===Number(b.room)&&r.active);
 const planId=typeof b.plan==="string"?b.plan:"";
 const dateStr=typeof b.date==="string"?b.date:"";
 const timeStr=typeof b.time==="string"?b.time:"";
 const p=serviceOnly?period(dateStr,timeStr,"4h"):period(dateStr,timeStr,planId);
 if(!p||p.start<vietnamNow()||(!serviceOnly&&!room))return reply({error:"Vui lòng chọn phòng và thời gian hợp lệ trong tương lai."},400);
 const guests=Number(b.guests);if(!Number.isInteger(guests)||guests<1||guests>100)return reply({error:"Số khách không hợp lệ."},400);
 const serviceExtras=cfg.services.filter(s=>serviceOnly&&s.active&&["bbq","food"].includes(s.id)&&Number(b.extras?.[s.id])>0).map(s=>({...s,quantity:Math.min(100,Math.floor(Number(b.extras?.[s.id])))}));
 if(serviceOnly&&!serviceExtras.some(s=>s.id==="bbq"||s.id==="food"))return reply({error:"Chọn dịch vụ BBQ hoặc đồ ăn."},400);
 if(room&&!canBookPlan(room.id,planId))return reply({error:"Phòng 09 chỉ nhận combo ngày đêm từ 14:00 – 11:00 hôm sau."},400);
 const price=room?room.prices[planId]??null:null;
 const breakfast=room&&planId==="daynight"?breakfastItems(b.breakfast):[];
 const breakfastTotal=breakfast.reduce((n,s)=>n+s.price*s.quantity,0);
 const bbqRequested=!!room&&b.bbqRequested===true;
 const extras=serviceOnly?serviceExtras:[...breakfast,...(bbqRequested?[{id:"bbq",name:"Tiệc BBQ – liên hệ báo giá riêng",price:null,unit:"tiệc",active:true,quantity:1}]:[])];
 const total=serviceOnly?serviceExtras.reduce((n,s)=>n+(s.price??0)*s.quantity,0):(price??0)+breakfastTotal;
 const unknown=!!room&&price==null;
 const isHold=!!room&&!unknown&&total>0;
 if(room&&!isHold)return reply({error:"Giá phòng hoặc dịch vụ chưa được cập nhật. Vui lòng liên hệ Inspire 0937 729 001 để có báo giá trước khi chuyển khoản."},400);
 const id="INS-"+crypto.randomUUID().slice(0,8).toUpperCase(),token=crypto.randomUUID(),holdExpires=new Date(Date.now()+holdMinutes*60000).toISOString();
 const data={source:"website" as const,name:isHold?"Khách đang giữ phòng":name,phone:isHold?"":phone,note,guests,plan:serviceOnly?"Dịch vụ":plans.find(x=>x.id===planId)?.name,roomName:room?.name??"Không đặt phòng",price,extras,total,breakfastTotal,bbqRequested,...(isHold?{holdTokenHash:await hashToken(token),holdExpires}: {})};
 const res=await db().prepare("INSERT INTO bookings(id,room,start,end,status,data,created) SELECT ?,?,?,?,?,?,? WHERE ? IS NULL OR (NOT EXISTS (SELECT 1 FROM bookings other WHERE other.room=? AND "+activeSql+" AND "+bookingOverlapSql("other.start","other.end","?","?")+") AND "+lockSql+")").bind(id,room?.id??null,p.start,p.end,isHold?"holding":"pending",JSON.stringify(data),now,room?.id??null,room?.id??null,now,p.end,p.start,JSON.stringify(initialBlocks),room?.id??null,p.end,p.start).run();
 if(!res.meta.changes)return reply({error:TURNOVER_BUFFER_MINUTES>0?`Phòng đã có khách, đang được giữ hoặc cần ${TURNOVER_BUFFER_MINUTES} phút dọn phòng giữa hai lượt. Vui lòng chọn phòng hoặc giờ khác.`:"Phòng đã có khách hoặc đang được giữ. Vui lòng chọn phòng hoặc giờ khác."},409);
 return reply(isHold?{id,status:"holding",token,holdExpires,total,roomPrice:price,breakfastTotal,bbqRequested,start:p.start,end:p.end}:{id,status:"pending"},201);
}catch{return reply({error:"Không gửi được yêu cầu. Vui lòng thử lại."},500)}}
