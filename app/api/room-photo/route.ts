import {env} from "cloudflare:workers";
import {reply,requirePermission} from "@/lib/server-inspire";
export const dynamic="force-dynamic";
const pattern=/^room-[1-9]-[a-f0-9-]{36}\.jpg$/;
export async function GET(req:Request){
 const key=new URL(req.url).searchParams.get("key")??"";
 if(!pattern.test(key))return reply({error:"Ảnh không hợp lệ."},404);
 try{
  if(!env.BUCKET)return reply({error:"Không thể tải ảnh."},503);
  const image=await env.BUCKET.get(key);
  if(!image)return reply({error:"Không tìm thấy ảnh."},404);
  return new Response(image.body,{headers:{"Content-Type":"image/jpeg","Cache-Control":"public, max-age=31536000, immutable","X-Content-Type-Options":"nosniff"}});
 }catch{return reply({error:"Không thể tải ảnh."},503)}
}
export async function POST(req:Request){
 try{
  const auth=await requirePermission(req,"rooms:manage",{
   unauthenticated:"Không có quyền tải ảnh.",
   forbidden:"Chỉ Chủ homestay mới có quyền tải ảnh phòng.",
  });
  if(!auth.ok)return auth.response;
  const room=Number(new URL(req.url).searchParams.get("room"));
  if(!Number.isInteger(room)||room<1||room>9)return reply({error:"Phòng không hợp lệ."},400);
  if(req.headers.get("Content-Type")!=="image/jpeg"||Number(req.headers.get("Content-Length")||0)>1500000)return reply({error:"Tệp không hợp lệ hoặc quá lớn."},400);
  if(!env.BUCKET)return reply({error:"Kho ảnh chưa sẵn sàng. Vui lòng thử lại."},503);
  const image=await req.arrayBuffer();
  const bytes=new Uint8Array(image);
  if(bytes.length<4||bytes.length>1500000||bytes[0]!==255||bytes[1]!==216||bytes[2]!==255||bytes[bytes.length-2]!==255||bytes[bytes.length-1]!==217)return reply({error:"Ảnh JPEG không hợp lệ hoặc quá lớn."},400);
  const key="room-"+room+"-"+crypto.randomUUID()+".jpg";
  await env.BUCKET.put(key,image,{httpMetadata:{contentType:"image/jpeg"}});
  return reply({url:"/api/room-photo?key="+key},201);
 }catch{return reply({error:"Không tải được ảnh. Vui lòng thử lại."},500)}
}
