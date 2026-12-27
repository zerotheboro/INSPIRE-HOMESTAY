export function InspireBrand({href="/"}:{href?:string}){
 return <a href={href} className="brand" aria-label="Inspire Homestay & Coffee">
   <span className="brand-emblem" aria-hidden="true"><span className="emblem-roof"/><span className="emblem-window"><i/><i/><i/><i/></span><span className="emblem-stem"/><i className="emblem-leaf left"/><i className="emblem-leaf right"/></span>
   <span className="brand-type"><span className="brand-wordmark">Inspire</span><span className="brand-caption">Homestay &amp; Coffee</span></span>
 </a>;
}
