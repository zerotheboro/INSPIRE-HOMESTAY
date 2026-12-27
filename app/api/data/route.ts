import { activeBookingSql,bufferedEndSql,db,settings,reply,getBlocks } from "@/lib/server-inspire";
export async function GET(){try{
 const s=await settings();const now=new Date().toISOString();const localNow=new Date(Date.now()+7*3600000).toISOString().slice(0,16);
 const busy=await db().prepare("SELECT room,start,end FROM bookings WHERE room IS NOT NULL AND "+activeBookingSql()+" AND "+bufferedEndSql("end")+" >= ?").bind(now,localNow).all<{room:number;start:string;end:string}>();
 const bookingBusy=busy.results.map(({room,start,end})=>({room:Number(room),start:String(start),end:String(end),kind:"booking" as const}));
 const blocks=(await getBlocks()).filter(b=>b.end>=localNow).map(({room,start,end})=>({room,start,end,kind:"block" as const}));
 return reply({...s,busy:[...bookingBusy,...blocks]});
}catch{return reply({error:"Không thể tải dữ liệu. Vui lòng thử lại."},503)}}
