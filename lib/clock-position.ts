export function clockPosition(geo: Geolocation, radius: number, progress: (text:string)=>void, signal:AbortSignal,
  distanceToClinic?: (coords:GeolocationCoordinates)=>number|null) {
  return new Promise<GeolocationPosition>((resolve,reject)=>{
    if (typeof window !== "undefined" && !window.isSecureContext) return reject(new Error("Abra o DOCCLIN por HTTPS para permitir a localização."));
    if (!geo) return reject(new Error("Este aparelho não oferece localização."));
    const limit = Math.min(radius,100);
    let best = Infinity;
    let bestDistance:number|null = null;
    const describe = () => (bestDistance === null ? "" : "Distância estimada até a clínica: " + Math.round(bestDistance) + " m. Raio permitido: " + radius + " m. ")
      + "Margem de erro do aparelho: " + Math.ceil(best) + " m. ";
    let unavailable = false;
    let id:number | undefined;
    let done = false;
    const cleanup = () => {
      done = true;
      clearTimeout(timer);
      signal.removeEventListener("abort",cancel);
      if (id !== undefined) geo.clearWatch(id);
    };
    const fail = (message:string) => { cleanup(); reject(new Error(message)); };
    const cancel = () => fail("Marcação cancelada.");
    const timeout = () => fail(Number.isFinite(best)
      ? describe() + "Limite de erro: " + limit + " m. Tente com a localização precisa ativada no celular."
      : unavailable ? "O aparelho não conseguiu calcular a posição. Confira a localização do dispositivo e tente perto de uma janela."
      : "O aparelho não retornou uma posição em 20 segundos. Mantenha o site aberto e tente novamente perto de uma janela.");
    const timer = setTimeout(timeout,20000);
    if (signal.aborted) return cancel();
    signal.addEventListener("abort",cancel);
    progress("Buscando sua localização…");
    try {
      id = geo.watchPosition(position=>{
        if(done) return;
        const accuracy = position.coords.accuracy;
        if(!Number.isFinite(accuracy) || accuracy < 0) return;
        if(accuracy <= limit) { cleanup(); resolve(position); return; }
        if (accuracy < best) {
          best = accuracy;
          bestDistance = distanceToClinic?.(position.coords) ?? null;
        }
        progress(describe() + "Aguardando uma leitura de até " + limit + " m…");
      },error=>{
        if(done) return;
        if(error.code===1) fail("Permita a localização nas configurações deste site e do navegador. Ative a localização do computador ou celular e, se disponível, a localização precisa. Depois tente novamente.");
        else if(error.code===2) { unavailable=true; progress("Aguardando o aparelho calcular sua posição…"); }
        else if(error.code===3) timeout();
      },{enableHighAccuracy:true,maximumAge:0,timeout:20000});
      if(done) geo.clearWatch(id);
    } catch { fail("Não foi possível iniciar o GPS. Verifique a permissão de localização."); }
  });
}
