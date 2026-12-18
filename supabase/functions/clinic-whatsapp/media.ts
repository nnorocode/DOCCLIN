import {meta} from "../_shared/clinic-whatsapp.ts";
import type {service} from "../_shared/assistant-runtime.ts";

export const seasonalTitles = new Map([
  ["new-year","Ano Novo"], ["womens-day","Dia Internacional da Mulher"],
  ["consumer-day","Dia do Consumidor"], ["lovers-day","Dia dos Namorados"],
  ["client-day","Dia do Cliente"], ["christmas","Natal"], ["mothers-day","Dia das Mães"],
  ["fathers-day","Dia dos Pais"], ["black-friday","Black Friday"],
  ["carnival","Carnaval"], ["easter","Páscoa"],
]);

export async function campaignImage(db: ReturnType<typeof service>, business:string, reference:unknown) {
  const prefix = "docclin-storage://app-files/"+business+"/support/";
  if (typeof reference!=="string" || !reference.startsWith(prefix)) throw new Error("image");
  const file = reference.slice(prefix.length);
  if (!/^[a-f0-9]{64}\.(png|jpg)$/.test(file)) throw new Error("image");
  const {data,error} = await db.storage.from("app-files").download(business+"/support/"+file);
  if (error || !data || !data.size || data.size>5_000_000) throw new Error("image");
  const bytes = new Uint8Array(await data.slice(0,8).arrayBuffer());
  const signature = data.type==="image/png" ? [137,80,78,71,13,10,26,10] : [255,216,255];
  if (!["image/png","image/jpeg"].includes(data.type) || !signature.every((value,i)=>bytes[i]===value)) throw new Error("image");
  return data;
}

async function upload(path:string, headers:Record<string,string>, body:Blob|FormData) {
  const version = Deno.env.get("META_GRAPH_VERSION") || "v26.0";
  if (!/^v\d+\.0$/.test(version)) throw new Error("version");
  const result = await fetch("https://graph.facebook.com/"+version+"/"+path,{
    method:"POST",headers,body,redirect:"error",signal:AbortSignal.timeout(20000),
  });
  if (!result.ok) throw new Error("upload");
  return await result.json();
}

export async function reviewImage(image:Blob, grant:string, appId:string) {
  const session = await meta(appId+"/uploads",grant,{},new URLSearchParams({
    file_length:String(image.size),file_type:image.type,file_name:image.type==="image/png"?"campaign.png":"campaign.jpg",
  }));
  if (typeof session.id!=="string" || !session.id.startsWith("upload:")) throw new Error("upload");
  const result = await upload(session.id,{Authorization:"OAuth "+grant,file_offset:"0","Content-Type":"application/octet-stream"},image);
  if (typeof result.h!=="string" || !result.h) throw new Error("upload");
  return {type:"HEADER",format:"IMAGE",example:{header_handle:[result.h]}};
}

export async function messageImage(image:Blob, grant:string, phone:string) {
  const form = new FormData();
  form.set("messaging_product","whatsapp");
  form.set("type",image.type);
  form.set("file",image,image.type==="image/png"?"campaign.png":"campaign.jpg");
  const result = await upload(phone+"/media",{Authorization:"Bearer "+grant},form);
  if (typeof result.id!=="string" || !result.id) throw new Error("upload");
  return {type:"header",parameters:[{type:"image",image:{id:result.id}}]};
}
