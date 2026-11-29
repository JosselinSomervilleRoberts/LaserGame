import {setTimeout as pause} from 'node:timers/promises';
import {planUpdates} from '../web/updates.mjs';
import {requestHost,ConnectionError} from './real-source.mjs';

export class FleetUpdater {
  constructor({ota,request=requestHost,wait=pause}={}){this.ota=ota;this.request=request;this.wait=wait;this.job=null;this.starting=false;this.closed=false;}
  active(){return this.starting||!!(this.job&&!['complete','failed'].includes(this.job.state));}
  status(){return this.job?{...this.job,upload:this.ota.status()}: {state:'idle'};}
  async snapshot(){const response=await this.request({origin:'http://192.168.4.1'},'/api/devices');return JSON.parse(response.text);}
  async start(input){
    if(this.closed)throw new ConnectionError('OTA_CLOSED','Updater is closed.');
    if(this.active())throw new ConnectionError('OTA_BUSY','A fleet update is in progress.');
    if(input.confirmed!==true||!Array.isArray(input.keys)||!input.keys.length||input.keys.length>32)throw new ConnectionError('INVALID_SELECTION','Confirm the stopped match, stable power and selected equipment.');
    this.starting=true;
    try{
    const data=await this.snapshot();
    if(!Number.isInteger(data.hostPlayer)||data.hostPlayer<1||data.hostPlayer>9)throw new ConnectionError('INVALID_HOST','No valid host gun report.');
    const plan=planUpdates(data.devices,input.keys,data.hostPlayer);
    for(const kind of new Set(plan.map(d=>d.kind)))this.ota.image(kind);
    this.job={state:'preparing',hostPlayer:data.hostPlayer,index:0,devices:plan.map(d=>({...d,state:'queued'})),error:null};
    void this.run(input.password??'');
    return this.status();
    }finally{this.starting=false;}
  }
  checkOpen(){if(this.closed)throw new Error('Updater closed. Remaining devices were not updated.');}
  close(){this.closed=true;}
  async run(password){
    try{
      for(let index=0;index<this.job.devices.length;index++){
        this.checkOpen();
        this.job.index=index;const device=this.job.devices[index];
        this.job.state=device.state='preparing';
        const current=await this.snapshot();
        this.checkOpen();
        planUpdates(current.devices,[device.kind+':'+device.id],current.hostPlayer);
        if(current.hostPlayer!==this.job.hostPlayer)throw new Error('The host gun changed.');
        const response=await this.request({origin:'http://192.168.4.1'},'/api/maintenance',{method:'POST',body:new URLSearchParams({kind:device.kind,id:device.id}).toString()});
        if(response.status!==202)throw new Error('Device did not accept update preparation.');
        const result=JSON.parse(response.text);
        if(result.shared!==true||result.kind!==device.kind||result.id!==device.id||!Number.isInteger(result.token))throw new Error('This device needs the shared-OTA firmware first.');
        device.ip=result.ip;
        let accepted=false;
        for(let attempt=0;attempt<8;attempt++){
          await this.wait(250);
          const report=await this.snapshot();
          if(report.update?.token!==result.token)continue;
          if(report.update.state==='accepted'){accepted=true;break;}
          if(['busy','disabled','timeout'].includes(report.update.state))throw new Error('Update request '+report.update.state);
        }
        if(!accepted)throw new Error('No application acknowledgement. The request was not repeated.');
        this.job.state=device.state='uploading';
        // Discovery can retry while the board joins the existing arena AP;
        // start() does not transmit firmware until its authenticated identity matches.
        let started=false;
        for(let attempt=0;attempt<12;attempt++){
          await this.wait(1000);
          this.checkOpen();
          try{await this.ota.start({...device,password,confirmed:true});started=true;break;}
          catch(error){if(!['TIMEOUT','NETWORK_UNREACHABLE','CONNECTION_REFUSED'].includes(error.code))throw error;}
        }
        if(!started)throw new Error('Device never reached shared maintenance Wi-Fi.');
        for(let attempt=0;attempt<360&&['checking','uploading'].includes(this.ota.status().state);attempt++)await this.wait(500);
        if(this.ota.status().state!=='complete')throw new Error(this.ota.status().error??'Upload was not confirmed.');
        this.job.state=device.state='restarting';
        let returned=false;
        for(let attempt=0;attempt<30;attempt++){
          await this.wait(1000);
          this.checkOpen();
          try{const report=await this.snapshot();const match=report.devices.find(d=>d.kind===device.kind&&d.id===device.id);if(match?.online&&match.age<=1&&match.sharedUpdateReady){returned=true;break;}}catch{}
        }
        if(!returned)throw new Error('Firmware was uploaded, but the device did not report back. Remaining devices were not updated.');
        device.state='complete';
      }
      this.job.state='complete';
    }catch(error){this.job.state='failed';this.job.error=error.message;this.job.devices[this.job.index].state='failed';this.job.devices[this.job.index].error=error.message;}
  }
}
