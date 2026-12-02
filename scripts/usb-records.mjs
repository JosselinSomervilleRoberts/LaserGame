import {statSync} from 'node:fs';
import {ConnectionError} from './real-source.mjs';

// Operator/CLI observations only. This never opens a serial port or proves RF
// presence. devfs inode + device number bind the observation to this plug.
export class UsbRecords {
  constructor({listPorts,stat=statSync,now=Date.now}){this.listPorts=listPorts;this.stat=stat;this.now=now;this.records=new Map();}
  async ports(){
    const ports=await this.listPorts(),present=new Set();
    const result=ports.map(port=>{
      let key=null;try{const s=this.stat(port.port);if(s.ino)key=[s.dev,s.ino,s.rdev].join(':');}catch{}
      present.add(port.port);
      const stored=this.records.get(port.port);
      if(stored&&stored.key!==key)this.records.delete(port.port);
      const current=stored?.key===key&&key?stored:null;
      const age=current?this.now()-current.at:Infinity;
      return {...port,connectionKey:key,...(current?{record:{...current.record,updatedAt:current.at,statusFresh:age>=0&&age<10000}}:{})};
    });
    for(const port of this.records.keys())if(!present.has(port))this.records.delete(port);
    return result;
  }
  async record(input){
    if(!input||typeof input.port!=='string'||input.port.length>256||!['gun','target'].includes(input.kind)||
      !Number.isInteger(input.id)||input.id<1||input.id>(input.kind==='gun'?15:254)||
      !['connected','uploading','complete','failed'].includes(input.state)||
      (input.position!==undefined&&(input.kind!=='target'||!['Front','Back'].includes(input.position)))||
      (input.firmwareCode!==undefined&&(!Number.isInteger(input.firmwareCode)||input.firmwareCode<100||input.firmwareCode>65535))||
      (input.progress!==undefined&&(!Number.isFinite(input.progress)||input.progress<0||input.progress>100)))
      throw new ConnectionError('INVALID_USB_RECORD','Invalid USB observation');
    const port=(await this.ports()).find(p=>p.port===input.port);
    if(!port?.connectionKey)throw new ConnectionError('USB_PORT_MISSING','USB port is absent or its current plug cannot be identified');
    if(input.connectionKey!==undefined&&input.connectionKey!==port.connectionKey)throw new ConnectionError('USB_CHANGED','USB plug changed after inspection');
    const record={kind:input.kind,id:input.id,state:input.state,
      ...(input.position!==undefined?{position:input.position}:{}),
      ...(input.firmwareCode!==undefined?{firmwareCode:input.firmwareCode}:{}),
      ...(input.progress!==undefined?{progress:Math.round(input.progress)}:{})};
    this.records.set(input.port,{key:port.connectionKey,record,at:this.now()});
    return {recorded:true,connectionKey:port.connectionKey};
  }
}
