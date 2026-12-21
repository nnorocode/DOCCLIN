export function clockPosition(geo: Geolocation, radius: number, progress: (text:string)=>void, signal:AbortSignal,
  distanceToClinic?: (coords:GeolocationCoordinates)=>number|null, businessId?:string) {
  return new Promise<GeolocationPosition>((resolve,reject)=>{
    if (typeof window !== "undefined" && !window.isSecureContext) return reject(new Error("Abra o DOCCLIN por HTTPS para permitir a localização."));
    if (!geo) return reject(new Error("Este aparelho não oferece localização."));
    const limit = Math.min(radius,100);
    let imprecise = false;
    let unavailable = false;
    let id:number | undefined;
    let done = false;
    let retry:ReturnType<typeof setTimeout>|undefined;
    const cleanup = () => {
      done = true;
      clearTimeout(timer);
      clearTimeout(retry);
      signal.removeEventListener("abort",cancel);
      if (id !== undefined) geo.clearWatch(id);
    };
    const fail = (message:string) => { cleanup(); reject(new Error(message)); };
    const cancel = () => fail("Marcação cancelada.");
    const timeout = () => fail(imprecise
      ? "Não foi possível confirmar a localização. Tente novamente com a localização precisa ativada."
      : unavailable ? "O aparelho não conseguiu calcular a posição. Confira a localização do dispositivo e tente perto de uma janela."
      : "O aparelho não retornou uma posição em 20 segundos. Mantenha o site aberto e tente novamente perto de uma janela.");
    const timer = setTimeout(timeout,20000);
    if (signal.aborted) return cancel();
    signal.addEventListener("abort",cancel);
    progress("Buscando sua localização…");
    try {
      const read = (position:GeolocationPosition) => {
        if(done) return;
        const accuracy = position.coords.accuracy;
        if(!Number.isFinite(accuracy) || accuracy < 0) return;
        const distance = businessId === "8ef4b6a8-a7ed-41fa-8ffc-e8ebb86b024f"
          ? distanceToClinic?.(position.coords) : null;
        const fits = distance != null && distance >= 0 && distance + accuracy <= radius;
        if (accuracy <= limit || fits) { cleanup(); resolve(position); return; }
        imprecise = true;
        progress("Aguardando uma localização mais precisa…");
        scheduleRetry();
      };
      const scheduleRetry = () => {
        if (done || retry !== undefined || !geo.getCurrentPosition) return;
        retry = setTimeout(() => {
          if (done) return;
          progress("Conferindo a localização novamente…");
          try {
            geo.getCurrentPosition(read, error => {
              if (!done && error.code === 1) onError(error);
            }, {enableHighAccuracy:true,maximumAge:0,timeout:10000});
          } catch { /* A observação principal continua ativa. */ }
        }, 2500);
      };
      const onError = (error:GeolocationPositionError) => {
        if(done) return;
        if(error.code===1) fail("Permita a localização nas configurações deste site e do navegador. Ative a localização do computador ou celular e, se disponível, a localização precisa. Depois tente novamente.");
        else if(error.code===2) { unavailable=true; progress("Aguardando o aparelho calcular sua posição…"); scheduleRetry(); }
        else if(error.code===3) timeout();
      };
      id = geo.watchPosition(read,onError,{enableHighAccuracy:true,maximumAge:0,timeout:20000});
      if(done) geo.clearWatch(id);
    } catch { fail("Não foi possível iniciar o GPS. Verifique a permissão de localização."); }
  });
}
