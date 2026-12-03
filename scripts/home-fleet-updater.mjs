import {createHash,randomInt} from 'node:crypto';
import {mkdir,writeFile,rename} from 'node:fs/promises';
import {FleetUpdater} from './fleet-updater.mjs';
import {HomeOtaServer} from './home-ota-server.mjs';
import {ConnectionError} from './real-source.mjs';
import {configuredPassword} from './ota-source.mjs';

// The inherited Main relay is temporary migration/recovery, not direct transport.
export class HomeFleetUpdater extends FleetUpdater {
  constructor(options={}){super(options);this.homeServer=options.homeServer??new HomeOtaServer();this.homeJournal=options.homeJournal??new URL('../.local/home-ota.json',import.meta.url);}
  async start(input){
    if(input.transport!==undefined&&!['home','relay'].includes(input.transport))throw new ConnectionError('INVALID_REQUEST','Choose home OTA or relay migration');
    if(input.transport!=='home')return super.start(input);
    if(this.active())throw new ConnectionError('OTA_BUSY','A batch is already running');
    if(input.confirmed!==true)throw new ConnectionError('UPDATE_CONFIRMATION','Confirm stable power and stopped games');
    this.starting=true;this.stopRequested=false;
    try{
      const password=input.password||configuredPassword();
      if(typeof password!=='string'||!password.length||Buffer.byteLength(password)>63)throw new ConnectionError('OTA_PASSWORD_REQUIRED','Configure the private OTA password');
      const report=await this.readRelay();
      if(report.homeOtaV1!==true)throw new ConnectionError('HOME_OTA_MIGRATION','Select Main in a relay migration batch first; Main was not added');
      const {data,plan}=await this.readyPlan(await this.snapshot(),input.keys,{allowLocalMain:true});
      if(data.hostPlayer!==data.mainPlayer||data.hostPlayer!==input.expectedHostPlayer||data.mainTerm!==input.expectedMainTerm)
        throw new ConnectionError('SOURCE_CHANGED','Select the exact current Main for home OTA');
      if(data.testMode!==false)throw new ConnectionError('HOME_OTA_TESTING','Stop independent testing before home OTA');
      if(!data.home?.connected)throw new ConnectionError('HOME_OTA_NETWORK','Main must be connected to home Wi-Fi');
      if(plan.some(p=>data.devices.find(d=>d.kind===p.kind&&d.id===p.id)?.firmwareCode<413))
        throw new ConnectionError('HOME_OTA_MIGRATION','Selected old boards need one relay migration first; no device was dispatched');
      const images=[];
      for(const kind of new Set(plan.map(d=>d.kind))){const manifest=this.image(kind),bytes=this.read(manifest.path);
        if(manifest.homeOtaV1!==true||bytes.length!==manifest.bytes||createHash('sha256').update(bytes).digest('hex')!==manifest.sha256)
          throw new ConnectionError('INVALID_FIRMWARE','Build and verify home-OTA firmware first');
        images.push({...manifest,kind,bytes,md5:createHash('md5').update(bytes).digest('hex')});}
      this.password=password;
      this.job={jobId:randomInt(1,0x7fffffff),state:'preparing',transport:'home',hostPlayer:data.mainPlayer,term:data.mainTerm,index:0,
        devices:plan.map(d=>({...d,state:'queued'})),error:null,parallel:3};
      const builds=await this.selectedBuilds(this.job,password,plan,images,data.devices);
      for(const d of this.job.devices){const image=images.find(i=>i.kind===d.kind),build=builds.builds.find(b=>b.kind===d.kind&&b.id===d.id);
        if(input.force!==true&&build?.firmwareCode===image.firmwareCode&&build.fingerprint?.toLowerCase()===image.md5.slice(0,16))d.state='skipped';}
      const endpoint=await this.homeServer.start(data.home.ip,password);
      await this.persistHome();
      this.runHome(images,endpoint).catch(error=>{this.job.state='failed';this.job.error=error.message;});
      return this.status();
    }catch(error){
      if(this.job?.transport==='home'&&!['complete','failed','cancelled'].includes(this.job.state)){this.job.state='failed';this.job.error=error.message;}
      await this.homeServer.close();this.password='';throw error;
    }
    finally{this.starting=false;}
  }
  async persistHome(){
    const path=this.homeJournal,temporary=new URL(path.href+'.tmp');
    await mkdir(new URL('.',path),{recursive:true});await writeFile(temporary,JSON.stringify(this.job),{mode:0o600});await rename(temporary,path);
  }
  async homeStatus(device){
    const reply=await this.request({password:this.password},'/api/home?t='+device.token);
    if(reply.status!==200)throw new ConnectionError('HOME_OTA_STATUS','Home job status unavailable');
    let r;try{r=JSON.parse(reply.text);}catch{throw new ConnectionError('HOME_OTA_STATUS','Invalid home job status');}
    if(r.mainPlayer!==this.job.hostPlayer||r.mainTerm!==this.job.term||r.token!==device.token)
      throw new ConnectionError('SOURCE_CHANGED','Home update authority/job changed');
    if(r.state===0)throw new ConnectionError('HOME_OTA_STATUS','The dispatch record has not been observed; outcome remains unknown');
    if(r.kind!==device.kind||r.id!==device.id)throw new ConnectionError('SOURCE_CHANGED','Home receiver identity changed');
    if(![1,2,4,5].includes(r.state)||typeof r.online!=='boolean'||!Number.isInteger(r.firmwareCode)||!Number.isInteger(r.lastFlashToken))
      throw new ConnectionError('HOME_OTA_STATUS','Invalid home job proof');
    if(r.memory!==undefined){const m=r.memory;
      if(!m||!Number.isInteger(m.heap)||m.heap<0||m.heap>81920||!Number.isInteger(m.maxBlock)||m.maxBlock<0||m.maxBlock>m.heap||!Number.isInteger(m.monitorBytes)||m.monitorBytes<0||m.monitorBytes>5910)
        throw new ConnectionError('HOME_OTA_STATUS','Invalid home RAM observation');
    }
    return r;
  }
  async dispatchHome(device,image,endpoint){
    this.checkStop();this.checkOpen();
    const data=await this.snapshot();
    if(data.hostPlayer!==this.job.hostPlayer||data.mainPlayer!==this.job.hostPlayer||data.mainTerm!==this.job.term||data.testMode!==false||
       data.meta?.gameEnded===false||data.devices.some(d=>d.kind==='gun'&&d.online&&d.playing))throw new ConnectionError('SOURCE_CHANGED','Main/game changed before home dispatch');
    const observed=data.devices.find(d=>d.kind===device.kind&&d.id===device.id);
    device.mainMemoryBefore={heap:Number.isInteger(data.heap)?data.heap:null,maxBlock:null,monitorBytes:null};
    if(!observed?.online||observed.statusFresh===false||observed.firmwareCode<413||observed.controlReady===false&&!(device.kind==='gun'&&device.id===this.job.hostPlayer))
      throw new ConnectionError('HOME_OTA_OFFLINE','Selected home receiver is no longer ready');
    do{device.token=randomInt(1,0x1000000);}while(device.token===observed.lastFlashToken||this.homeServer.jobs.has(device.token));
    device.state='preparing';device.expectedFirmware=image.firmwareCode;
    const transfer=this.homeServer.add({kind:device.kind,id:device.id,token:device.token,main:this.job.hostPlayer,term:this.job.term},image);
    await this.persistHome(); // Durable intent before any radio dispatch; never resume automatically.
    const spec=endpoint.address.split('.').concat(endpoint.port,image.bytes.length,image.firmwareCode).join(',');
    // Exactly one POST. A lost reply is not permission to submit it again.
    let reply;
    try{reply=await this.request({password:this.password},'/api/home',{method:'POST',body:new URLSearchParams({kind:device.kind,id:device.id,token:device.token,
      job:spec,scope:this.job.hostPlayer+','+this.job.term}).toString()});}
    catch(error){device.dispatchUnknown=true;device.dispatchError=error.message;}
    if(reply&&reply.status!==202){
      transfer.state='cancelled';try{const rejected=JSON.parse(reply.text);if(reply.status===503&&Number.isInteger(rejected.memory?.heap)&&rejected.memory.required===12422&&typeof rejected.memory.largeSnapshot==='boolean')device.mainMemoryRejection=rejected.memory;}catch{}
      throw new ConnectionError('HOME_OTA_DISPATCH','Main rejected home dispatch (HTTP '+reply.status+'): '+reply.text);
    }
    if(reply){let accepted;try{accepted=JSON.parse(reply.text);}catch{}
      if(accepted?.token!==device.token||accepted.mainPlayer!==this.job.hostPlayer||accepted.mainTerm!==this.job.term||accepted.kind!==device.kind||accepted.id!==device.id){
        device.dispatchUnknown=true;device.dispatchError='Home dispatch receipt was not confirmed';
      }
    }
    device.state='waiting';device.dispatched=true;await this.persistHome();
    return transfer;
  }
  async waitHome(device,image,transfer){
    const deadline=this.now()+180000;let lastError;
    while(this.now()<deadline){
      this.checkOpen();
      if(transfer.state==='uploading')device.state='uploading';else if(transfer.state==='verifying')device.state='verifying';
      device.progress=transfer.sent?100:0;
      try{const r=await this.homeStatus(device);
        if(r.state===5&&r.online&&r.firmwareCode===image.firmwareCode&&r.lastFlashToken===device.token){device.mainMemoryAfter=r.memory??{heap:null,maxBlock:null,monitorBytes:null};device.state='verifying';return;}
        if(r.state===4)throw new ConnectionError('HOME_OTA_FAILED','Receiver failed/interrupted; firmware outcome needs inspection');
      }catch(error){lastError=error;
        if(error.code==='SOURCE_CHANGED'){this.stopRequested=true;device.dispatchUnknown=true;}
        else if(!['TIMEOUT','NETWORK_UNREACHABLE','CONNECTION_REFUSED','HOME_OTA_STATUS'].includes(error.code))throw error;
      }
      await this.wait(500);
    }
    throw new ConnectionError('HOME_OTA_TIMEOUT','No exact post-reboot proof; no automatic upload retry'+(lastError?': '+lastError.message:''));
  }
  async runHome(images,endpoint){
    try{
      const receivers=this.job.devices.filter(d=>d.state!=='skipped'&&!(d.kind==='gun'&&d.id===this.job.hostPlayer));
      const main=this.job.devices.find(d=>d.kind==='gun'&&d.id===this.job.hostPlayer&&d.state!=='skipped');
      for(let offset=0;offset<receivers.length;offset+=3){
        this.checkStop();const wave=receivers.slice(offset,offset+3),running=[];let dispatchError;
        for(const device of wave){
          const image=images.find(i=>i.kind===device.kind);
          try{const transfer=await this.dispatchHome(device,image,endpoint),promise=this.waitHome(device,image,transfer);promise.catch(()=>{});running.push({device,image,promise});}
          catch(error){device.state='failed';device.error=error.message;dispatchError=error;break;}
        }
        this.job.state='uploading';
        const settled=await Promise.allSettled(running.map(r=>r.promise));
        let error=dispatchError;
        for(let i=0;i<settled.length;++i)if(settled[i].status==='rejected'){running[i].device.state='failed';running[i].device.error=settled[i].reason.message;error??=settled[i].reason;}
        // All pulls settle before build probes; Main never allocates per-board build tables.
        for(let i=0;i<settled.length;++i)if(settled[i].status==='fulfilled'){
          const {device,image}=running[i];
          try{const result=await this.probeBuilds(this.job,this.password,[device.id],device.kind==='target'?device.id:0),build=result.builds.find(b=>b.kind===device.kind&&b.id===device.id);
            if(build?.firmwareCode!==image.firmwareCode||build.fingerprint?.toLowerCase()!==image.md5.slice(0,16))throw new ConnectionError('BUILD_RECOVERY_UNVERIFIED','Installed home OTA build is not confirmed');
            const proof=await this.homeStatus(device);if(proof.state!==5||!proof.online||proof.lastFlashToken!==device.token)throw new ConnectionError('BUILD_RECOVERY_UNVERIFIED','Receiver reboot proof changed');
            device.state='complete';this.homeServer.jobs.get(device.token).state='complete';
          }catch(e){device.state='failed';device.error=e.message;error??=e;}
        }
        await this.persistHome();if(error)throw error;
      }
      if(main){
        this.checkStop();const image=images.find(i=>i.kind==='gun'),transfer=await this.dispatchHome(main,image,endpoint);
        this.job.index=this.job.devices.indexOf(main);this.job.state='uploading';await this.waitHome(main,image,transfer);
        const data=await this.snapshot(),self=data.devices.find(d=>d.kind==='gun'&&d.id===main.id),report=await this.readRelay();
        if(data.hostPlayer!==main.id||data.mainPlayer!==main.id||data.mainTerm!==this.job.term||!self?.online||self.statusFresh===false||
           self.firmwareCode!==image.firmwareCode||data.lastFlashToken!==main.token||report.runningImage?.md5!==image.md5||report.runningImage?.size!==image.bytes.length||
           report.homeOtaV1!==true||!report.memory||report.memory.heap<12422||report.memory.maxBlock<6166)
          throw new ConnectionError('MAIN_RECOVERY_UNVERIFIED','Main needs exact image/reboot and fresh full feed with memory reserve');
        main.mainMemoryAfter={...report.memory};await this.onVerifiedMain(data);main.state='complete';
      }
      this.job.state=this.stopRequested?'cancelled':'complete';
    }catch(error){
      this.job.state=error.code==='OTA_STOPPED'?'cancelled':'failed';this.job.error=error.message;
      for(const d of this.job.devices)if(['preparing','waiting','uploading','verifying','restarting'].includes(d.state)){d.state='failed';d.error??=error.message;}
    }
    finally{
      for(const d of this.job.devices)if(d.state==='queued')d.state='cancelled';
      try{await this.persistHome();}finally{await this.homeServer.close();this.password='';}
    }
  }
  async stop(scope={}){
    if(this.job?.transport!=='home')return super.stop(scope);
    if(!this.active())return this.status();
    if(scope.expectedHostPlayer!==this.job.hostPlayer||scope.expectedMainTerm!==this.job.term||scope.expectedJobId!==this.job.jobId)
      throw new ConnectionError('SOURCE_CHANGED','A different batch is active; nothing cancelled');
    this.stopRequested=true;this.job.stopRequested=true;this.job.stopDetail='No more dispatches; all already dispatched flashes settle before stopping';return this.status();
  }
}
