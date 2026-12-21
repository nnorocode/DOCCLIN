export function clockPosition(geo: Geolocation, radius: number, progress: (text:string)=>void, signal:AbortSignal) {
  return new Promise<GeolocationPosition>((resolve,reject)=>{
    if (typeof window !== "undefined" && !window.isSecureContext) return reject(new Error("Abra o DOCCLIN por HTTPS para permitir a localização."));
    if (!geo) return reject(new Error("Este aparelho não oferece localização."));
    const limit = Math.min(radius,100);
    let best = Infinity;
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
      ? "Melhor precisão obtida de " + Math.ceil(best) + " m. Para marcar o ponto, o erro máximo é de " + limit + " m. Tente pelo celular com a localização precisa ativada, perto de uma janela ou ao ar livre."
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
        best = Math.min(best,accuracy);
        progress("Precisão de " + Math.ceil(best) + " m. Aguardando uma leitura de até " + limit + " m…");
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
