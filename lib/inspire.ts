import { BREAKFAST_PRICE, HOLD_MINUTES, type RoomCleanStatus } from "./policies";
export const amenities = ["Máy nước nóng","Máy lạnh","Cửa sổ","TV","Máy chiếu","Bếp","Board game"];
export const plans = [{id:"4h",name:"4 giờ",desc:"Chọn giờ bắt đầu",hours:4},{id:"8h",name:"8 giờ",desc:"Chọn giờ bắt đầu",hours:8},{id:"overnight",name:"Qua đêm",desc:"21:00 – 11:00 hôm sau",hours:14},{id:"daynight",name:"Ngày đêm",desc:"14:00 – 11:00 hôm sau",hours:21}];
export type Room={id:number;name:string;description:string;photo:string;photos?:string[];photoSeedVersion?:number;priceSeedVersion?:number;bedSize?:string;area:number;beds:number|null;bathroom:string;amenities:string[];prices:Record<string,number|null>;active:boolean;cleanStatus?:RoomCleanStatus;cleanUpdatedAt?:string};
export const defaultBedSize="1,8 × 2 m";
export const maxRoomPhotos=12;
export const seededRoomPhotos:Record<number,string[]>={1:Array.from({length:5},(_,i)=>"/room-photos/room-01-"+(i+1)+".jpeg"),2:Array.from({length:5},(_,i)=>"/room-photos/room-02-"+(i+1)+".webp"),3:Array.from({length:5},(_,i)=>"/room-photos/room-03-"+(i+1)+".webp"),6:Array.from({length:4},(_,i)=>"/room-photos/room-06-"+(i+1)+".jpeg")};
export function roomPhotos(room:Room){return Array.isArray(room.photos)?room.photos.filter(Boolean):room.photo?[room.photo]:[];}
export type Service={id:string;name:string;price:number|null;unit:string;active:boolean};
export const priceSeedVersion=1;
export function canBookPlan(roomId:number,planId:string){return plans.some(p=>p.id===planId)&&(roomId!==9||planId==="daynight")}
const pricesForRoom=(id:number):Record<string,number|null>=>id===1?{"4h":280000,"8h":420000,overnight:320000,daynight:600000}:id===9?{"4h":null,"8h":null,overnight:null,daynight:700000}:{"4h":230000,"8h":350000,overnight:280000,daynight:500000};
export const defaults:Room[]=Array.from({length:9},(_,i)=>({id:i+1,name:"Phòng "+String(i+1).padStart(2,"0"),description:"",photo:"",photos:seededRoomPhotos[i+1]??[],photoSeedVersion:seededRoomPhotos[i+1]?1:0,bedSize:defaultBedSize,area:50,beds:i===8?2:i===7?1:null,bathroom:i>=7?"Nhà vệ sinh riêng bên ngoài":"Nhà vệ sinh trong phòng",amenities:["Máy lạnh"],prices:pricesForRoom(i+1),priceSeedVersion,active:true}));
export const defaultServices:Service[]=[{id:"bbq",name:"Tiệc BBQ",price:null,unit:"tiệc",active:true},{id:"food",name:"Đồ ăn",price:null,unit:"phần",active:true},{id:"wash",name:"Máy giặt",price:null,unit:"lượt",active:true},{id:"dry",name:"Máy sấy",price:null,unit:"lượt",active:true}];
export const money=(v:number|null|undefined)=>v==null?"Liên hệ":new Intl.NumberFormat("vi-VN").format(v)+" đ";
export const vietnamNow=()=>new Date(Date.now()+7*3600000).toISOString().slice(0,16);
export function period(date:string,time:string,plan:string){
 const p=plans.find(x=>x.id===plan); if(!p||!/^\d{4}-\d{2}-\d{2}$/.test(date))return null;
 const t=plan==="overnight"?"21:00":plan==="daynight"?"14:00":time;
 if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(t))return null;
 const start=date+"T"+t;const ms=Date.parse(start+"Z");
 if(!Number.isFinite(ms)||new Date(ms).toISOString().slice(0,16)!==start)return null;
 return {start,end:new Date(ms+p.hours*3600000).toISOString().slice(0,16)};
}
export const dateLabel=(s:string)=>s?s.slice(8,10)+"/"+s.slice(5,7)+"/"+s.slice(0,4)+" · "+s.slice(11,16):"—";
export type Block={id:string;room:number;start:string;end:string;note:string};
export const initialBlocks:Block[]=[
 {id:"manual-room7-20261225",room:7,start:"2026-12-25T00:00",end:"2027-01-11T00:00",note:"Đã kín phòng đến hết 10/01/2027"},
 ...[1,2,3,4,6].map(room=>({id:"manual-ny-"+room,room,start:"2026-12-31T14:00",end:"2027-01-01T11:00",note:"Khách đã đặt ngày đêm 31/12 – 01/01"}))
];
export const holdMinutes=HOLD_MINUTES;

export const breakfastPrice=BREAKFAST_PRICE;
export const breakfastMenu=[{id:"breakfast-bun-rieu",name:"Bún riêu"},{id:"breakfast-hu-tiu",name:"Hủ tíu"},{id:"breakfast-com-suon",name:"Cơm sườn"}] as const;
export function breakfastItems(input:Record<string,unknown>|undefined){return breakfastMenu.map(m=>({id:m.id,name:m.name,price:breakfastPrice,unit:"phần",active:true,quantity:Math.max(0,Math.min(100,Math.floor(Number(input?.[m.id])||0)))})).filter(m=>m.quantity>0);}
