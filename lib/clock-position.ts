export function clockPosition(geo: Geolocation, radius: number, progress: (text:string)=>void, signal:AbortSignal) {
  return new Promise<GeolocationPosition>((resolve,reject)=>{
    if (!geo) return reject(new Error("Este aparelho não oferece localização."));
    const limit = Math.min(radius,100);
    let best = Infinity;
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
      ? "Melhor precisão obtida de " + Math.ceil(best) + " m. Para marcar o ponto, o erro máximo é de " + limit + " m. Tente pelo celular com a localização precisa ativada, perto de uma janela ou ao ar livre."
      : "Não foi possível obter a localização. Verifique a permissão do site e o GPS do aparelho.");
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
        best = Math.min(best,accuracy);
        progress("Precisão de " + Math.ceil(best) + " m. Aguardando uma leitura de até " + limit + " m…");
      },error=>{
        if(done) return;
        if(error.code===1) fail("Permita o acesso à localização nas configurações do navegador e do aparelho.");
        else if(error.code===3) timeout();
      },{enableHighAccuracy:true,maximumAge:0,timeout:20000});
      if(done) geo.clearWatch(id);
    } catch { fail("Não foi possível iniciar o GPS. Verifique a permissão de localização."); }
  });
}
