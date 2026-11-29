export const deviceKey=device=>device.kind+':'+device.id;
export function updateStatus(device,job){
  const labels={queued:'Queued',preparing:'Preparing',uploading:'Uploading',restarting:'Reconnecting',complete:'Updated',failed:'Failed',simulated:'Demo preview'};
  const active=['preparing','uploading','restarting'].includes(device.state);
  const percent=device.state==='uploading'&&job.upload?.state==='uploading'?' · '+Math.max(0,Math.min(100,Math.round(job.upload.progress)))+'%':'';
  return {label:(labels[device.state]??device.state)+percent,icon:active?'spinner':device.state==='complete'?'success':device.state==='failed'?'error':'queued',error:device.error??''};
}
export function canUpdate(device){
  return ['gun','target'].includes(device.kind)&&Number.isInteger(device.id)&&device.id>=1&&device.id<=(device.kind==='gun'?9:254)&&device.online&&device.protocol===5&&device.statusFresh!==false&&device.updateReady===true&&device.sharedUpdateReady===true&&device.controlReady!==false;
}
export function planUpdates(devices,keys,host){
  if(devices.some(d=>d.kind==='gun'&&d.online&&d.playing))throw new Error('Stop the match before preparing updates');
  const selected=new Set(keys);
  if(!selected.size)throw new Error('Select at least one device');
  const plan=[];
  for(const key of selected){const d=devices.find(d=>deviceKey(d)===key);if(!d||!canUpdate(d))throw new Error('A selected device is offline or needs the shared-OTA firmware first');plan.push({kind:d.kind,id:d.id});}
  return plan.sort((a,b)=>(a.kind==='gun'&&a.id===host?1:0)-(b.kind==='gun'&&b.id===host?1:0)||Number(a.kind==='gun')-Number(b.kind==='gun')||a.id-b.id);
}
