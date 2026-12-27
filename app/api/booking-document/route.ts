import {env} from "cloudflare:workers";
import {db,reply,requirePermission} from "@/lib/server-inspire";
export const dynamic="force-dynamic";
export async function GET(req:Request){try{
 const auth=await requirePermission(req,"docs:view",{
  unauthenticated:"Không có quyền xem tài liệu.",
  forbidden:"Tài khoản của bạn không có quyền xem giấy tờ khách hàng.",
 });
 if(!auth.ok)return auth.response;
 const u=new URL(req.url),id=u.searchParams.get("id")??"",kind=u.searchParams.get("kind")??"";
 if(!/^INS-[0-9A-F]{8}$/.test(id)||!["cccd","receipt"].includes(kind))return reply({error:"Tài liệu không hợp lệ."},404);
 const r=await db().prepare("SELECT data FROM bookings WHERE id=?").bind(id).first<{data:string}>();
 const key=r?JSON.parse(r.data).documents?.[kind]:null;
 if(typeof key!=="string"||!key.startsWith("private-booking/"+id+"/")||!env.BUCKET)return reply({error:"Không tìm thấy tài liệu."},404);
 const obj=await env.BUCKET.get(key);
 if(!obj)return reply({error:"Không tìm thấy tài liệu."},404);
 return new Response(obj.body,{headers:{"Content-Type":obj.httpMetadata?.contentType??"application/octet-stream","Cache-Control":"private, no-store, max-age=0","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'","Content-Disposition":"inline"}});
}catch{return reply({error:"Không xem được tài liệu."},500)}}
