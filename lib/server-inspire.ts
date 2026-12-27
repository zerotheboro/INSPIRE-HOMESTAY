import { env } from "cloudflare:workers";
import { defaults, defaultServices, roomPhotos, initialBlocks, type Room, type Service } from "./inspire";
import { getActor } from "./auth/session";
export function db(){if(!env.DB)throw new Error("Database unavailable");return env.DB;}
export async function settings(){
 const results=await db().batch<{id?:number;data?:string;value?:string}>([db().prepare("SELECT id,data FROM rooms"),db().prepare("SELECT value FROM config WHERE key='services'")]);
 const custom=new Map(results[0].results.map(x=>[Number(x.id),JSON.parse(String(x.data))]));
 return {rooms:defaults.map(base=>{const saved=custom.get(base.id) as Room|undefined;if(!saved)return base;let room=saved;if((base.photoSeedVersion??0)>(saved.photoSeedVersion??0))room={...room,photo:"",photos:[...new Set([...roomPhotos(base),...roomPhotos(saved)])],photoSeedVersion:base.photoSeedVersion};if((base.priceSeedVersion??0)>(saved.priceSeedVersion??0))room={...room,prices:base.prices,priceSeedVersion:base.priceSeedVersion};if(base.id===9)room={...room,prices:{"4h":null,"8h":null,overnight:null,daynight:room.prices.daynight}};return room;}),services:results[1].results.length?JSON.parse(String(results[1].results[0].value)) as Service[]:defaultServices};
}
export function reply(data:unknown,status=200){return Response.json(data,{status,headers:{"Cache-Control":"no-store"}})}
export async function admin(req:Request){return (await getActor(req))!==null;}
export async function getBlocks(){
 const raw=await db().prepare("SELECT value FROM config WHERE key='blocks'").first<{value:string}>();
 return raw?JSON.parse(raw.value) as import("./inspire").Block[]:initialBlocks;
}
export {
 activeBookingSql,
 bookingOverlapSql,
 bufferedEndSql,
 completedBookingSql,
 isCompletedRoomBooking,
 noBlockOverlapSql,
} from "./db/queries";
export {
 createSession,
 destroySession,
 getActor,
 requirePermission,
 revokeUserSessions,
 type AuthActor,
 type AuthSource,
} from "./auth/session";
export {
 can,
 isRoomCleanStatus,
 isStaffRole,
 permissionsForRole,
 STAFF_ROLE_LABELS,
 type Permission,
} from "./auth/roles";
export {
 hashPassword,
 sha256Hex,
 validatePasswordInput,
 verifyPassword,
 verifyPasswordWhenUserMissing,
} from "./auth/password";
export {
 addMinutesLocalIso,
 effectiveBookingEnd,
} from "./domain/availability";
export {
 calculateBookingTotals,
 calculateExtraHourSurcharge,
 validateExtraHours,
} from "./domain/pricing";
export {
 buildCreditCode,
 computeCreditExpiryIso,
 evaluateCreditRedemption,
 isBookingChannel,
 isPaymentStatus,
 isStayStatus,
 type PaymentStatus,
 type StayStatus,
} from "./domain/lifecycle";
