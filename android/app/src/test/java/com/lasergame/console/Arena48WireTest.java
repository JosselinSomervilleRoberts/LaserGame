package com.lasergame.console;

import static org.junit.Assert.*;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

public class Arena48WireTest {
  private static void u16(byte[] b,int at,int value){b[at]=(byte)value;b[at+1]=(byte)(value>>>8);}
  private static void u32(byte[] b,int at,long value){for(int i=0;i<4;i++)b[at+i]=(byte)(value>>>(8*i));}
  private static void seal(byte[] b){u32(b,b.length-4,ControlWire.crc(b,b.length-4));}
  private static void name(byte[] b,int at,String value){Arrays.fill(b,at,at+8,(byte)0);byte[] text=value.getBytes(StandardCharsets.US_ASCII);System.arraycopy(text,0,b,at,text.length);}
  private byte[] oldMonitor() throws Exception{
    try(java.io.InputStream in=getClass().getResourceAsStream("/monitor-v4-40-score-fresh.hex")){
      assertNotNull(in);return HexFormat.of().parseHex(new String(in.readAllBytes(),StandardCharsets.UTF_8).replaceAll("\\s",""));
    }
  }
  private byte[] monitor5()throws Exception{
    byte[] old=oldMonitor(),b=new byte[old.length+8*96+144];
    int profile=b.length-396,oldProfile=old.length-252;
    System.arraycopy(old,0,b,0,168);b[3]=5;b[6]=48;b[8]=b[9]=15;b[148]=4;
    u16(b,4,b.length);u16(b,14,408);u16(b,126,392);u16(b,160,32767);
    for(int i=0;i<48;i++){
      int at=168+i*96;boolean gun=i<15;int id=gun?i+1:i-14;
      System.arraycopy(old,gun?168:168+9*96,b,at,96);b[at]=(byte)(gun?1:2);b[at+1]=(byte)id;
      u16(b,at+6,408);u16(b,at+4,ControlWire.u16(b,at+4)&0x7fff);Arrays.fill(b,at+88,at+96,(byte)0);
      if(gun){int team=id==15?15:id-1,hue=team<8?team*32:(team&7)*32+16;u32(b,at+16,(hue|0x1f00|(team<<13)|(99<<17)|(255<<24))&0xffffffffL);}
      else u32(b,at+16,16|256|1024|2048|(15<<16));
    }
    System.arraycopy(old,168+40*96,b,168+48*96,oldProfile-(168+40*96));
    for(int id=1;id<=15;id++)name(b,profile+(id-1)*8,"GUN"+id);
    for(int team=0;team<16;team++){
      int at=profile+120+team*12;name(b,at,"TEAM"+team);b[at+8]=0x11;b[at+9]=0x22;b[at+10]=0x33;
    }
    System.arraycopy(old,oldProfile+168,b,profile+312,64);
    System.arraycopy(old,oldProfile+232,b,profile+376,16);seal(b);return b;
  }
  @Test public void currentMonitorKeepsAllFifteenPlayersAndSixteenTeams()throws Exception{
    byte[] b=monitor5();Map<String,Object> data=MonitorWire.decode(b);
    assertEquals(4,data.get("controlVersion"));assertEquals(48,((List<?>)data.get("devices")).size());
    Map<?,?> arena=(Map<?,?>)data.get("arena");assertEquals(15,((List<?>)arena.get("names")).size());assertEquals(16,((List<?>)arena.get("teams")).size());
    Map<?,?> last=(Map<?,?>)((List<?>)data.get("devices")).get(14);assertEquals(15L,((Number)last.get("team")).longValue());assertEquals(99L,((Number)last.get("ammo")).longValue());
    assertEquals(3,MonitorWire.decode(oldMonitor()).get("controlVersion"));
    for(int bad:new int[]{0,16}){byte[] invalid=b.clone();invalid[8]=(byte)bad;seal(invalid);assertThrows(IllegalArgumentException.class,()->MonitorWire.decode(invalid));}
    byte[] reserved=b.clone();u16(reserved,160,32768);seal(reserved);assertThrows(IllegalArgumentException.class,()->MonitorWire.decode(reserved));
  }
  @Test public void currentControlsBindMainAndDoNotTreatZeroAsAPlayer(){
    byte[] b=new byte[26];b[0]='L';b[1]='G';b[2]='C';b[3]=4;u32(b,4,42);b[8]=2;b[9]=15;u16(b,10,1);b[16]=15;u32(b,17,123);b[21]=15;seal(b);
    ControlWire.Command c=ControlWire.decode(b);assertEquals(15,c.target);assertEquals(15,c.expectedMainId);assertEquals(4,c.version);
    for(int bad:new int[]{0,16}){byte[] invalid=b.clone();invalid[9]=(byte)bad;seal(invalid);assertThrows(IllegalArgumentException.class,()->ControlWire.decode(invalid));}
    byte[] old=b.clone();old[3]=3;seal(old);assertThrows(IllegalArgumentException.class,()->ControlWire.decode(old));
    byte[] legacy=new byte[21];legacy[0]='L';legacy[1]='G';legacy[2]='C';legacy[3]=2;
    u32(legacy,4,42);legacy[8]=2;legacy[9]=1;u16(legacy,10,1);seal(legacy);
    ControlWire.Command readOnly=ControlWire.decode(legacy);assertEquals(2,readOnly.version);assertEquals(0,readOnly.expectedMainId);
    assertFalse(new ControlWire.Proof(1,true,1,123).matches(1,readOnly.expectedMainId,readOnly.expectedMainTerm));
    byte[] ack=new byte[20];ack[0]='L';ack[1]='G';ack[2]='A';ack[3]=4;u32(ack,4,42);u16(ack,8,200);seal(ack);
    assertEquals(4,ControlWire.ack(ack,200,42,4).get("version"));assertThrows(IllegalArgumentException.class,()->ControlWire.ack(ack,200,42,3));
  }
  @Test public void maintenanceControlsHaveExactCurrentShapesAndLegalHues(){
    byte[] reset=new byte[28];reset[0]='L';reset[1]='G';reset[2]='C';reset[3]=4;u32(reset,4,42);reset[8]=15;u16(reset,10,3);reset[16]=15;u32(reset,17,123);reset[21]=2;reset[22]=(byte)254;reset[23]=(byte)240;seal(reset);
    assertEquals(15,ControlWire.decode(reset).operation);
    for(int[] invalid:new int[][]{{21,3},{22,0},{22,255},{23,1},{12,1},{3,3}}){byte[] b=reset.clone();b[invalid[0]]=(byte)invalid[1];seal(b);assertThrows(IllegalArgumentException.class,()->ControlWire.decode(b));}
    byte[] main=Arrays.copyOf(reset,25);main[8]=16;main[9]=15;u16(main,10,0);seal(main);assertEquals(16,ControlWire.decode(main).operation);
    for(int id:new int[]{0,16}){byte[] b=main.clone();b[9]=(byte)id;seal(b);assertThrows(IllegalArgumentException.class,()->ControlWire.decode(b));}
  }
  @Test public void maintenanceCapabilityIsCurrentOnlyAndCannotReuseOtherReservedBits()throws Exception{
    byte[] current=monitor5();current[168+14*96+3]=1;seal(current);Map<String,Object> data=MonitorWire.decode(current);
    assertEquals(true,data.get("kitControls49"));assertEquals(true,((Map<?,?>)((List<?>)data.get("devices")).get(14)).get("kitControls49"));
    byte[] invalid=current.clone();invalid[168+14*96+3]=2;seal(invalid);assertThrows(IllegalArgumentException.class,()->MonitorWire.decode(invalid));
    byte[] legacy=oldMonitor();legacy[168+3]=1;seal(legacy);assertThrows(IllegalArgumentException.class,()->MonitorWire.decode(legacy));
  }
  @Test public void lowPowerControlsUseOneBooleanAndPowerReportsKeepUnknownAsNull()throws Exception{
    byte[] command=new byte[26];command[0]='L';command[1]='G';command[2]='C';command[3]=4;u32(command,4,42);command[8]=17;u16(command,10,1);command[16]=15;u32(command,17,123);command[21]=1;seal(command);
    assertEquals(17,ControlWire.decode(command).operation);
    for(int[] change:new int[][]{{21,2},{9,1},{12,1},{3,3}}){byte[] bad=command.clone();bad[change[0]]=(byte)change[1];seal(bad);assertThrows(IllegalArgumentException.class,()->ControlWire.decode(bad));}
    byte[] frame=monitor5();u16(frame,14,410);for(int i=0;i<48;i++){int at=168+i*96;u16(frame,at+6,410);frame[at+3]=4;}seal(frame);
    assertEquals(false,MonitorWire.decode(frame).get("lowPower"));int at=168+14*96;frame[at+3]=6;seal(frame);assertEquals(true,MonitorWire.decode(frame).get("lowPower"));
    frame[at+3]=2;seal(frame);assertNull(MonitorWire.decode(frame).get("lowPower"));frame[at+3]=8;seal(frame);assertThrows(IllegalArgumentException.class,()->MonitorWire.decode(frame));
    byte[] old=monitor5();old[at+3]=4;seal(old);assertThrows(IllegalArgumentException.class,()->MonitorWire.decode(old));
  }
  @Test public void currentHistoryHasSixteenTeamsAndARealPlayer15()throws Exception{
    JSONObject result=GameHistoryTest.result("expanded");result.put("version",3).put("teamPolicy","all-teams");
    JSONArray teams=result.getJSONArray("teams");for(int i=8;i<16;i++)teams.put(new JSONObject().put("id",i).put("name","TEAM"+i).put("color","#112233").put("lightsOff",false));
    result.getJSONArray("players").getJSONObject(0).put("id",15).put("team",15);
    result.put("winner",new JSONObject().put("kind","team").put("id",15));
    assertEquals(15,GameHistory.validate(result).getJSONArray("players").getJSONObject(0).getInt("id"));
    result.put("version",2);assertThrows(IllegalArgumentException.class,()->GameHistory.validate(result));
    assertTrue(ApiPolicy.hostId(15));assertFalse(ApiPolicy.hostId(0));assertFalse(ApiPolicy.hostId(16));
    assertEquals(15,ApiPolicy.serviceGun("lasergame-gun-15","_lasergame._tcp."));
  }
  private static byte[] deviceControl(int operation,byte[] payload){
    byte[] b=new byte[25+payload.length];b[0]='L';b[1]='G';b[2]='C';b[3]=4;b[8]=(byte)operation;u32(b,4,73);u16(b,10,payload.length);b[16]=15;u32(b,17,123);System.arraycopy(payload,0,b,21,payload.length);seal(b);return b;
  }
  @Test public void devicePowerColorAndTestControlsKeepExactScopeAndValidateNewPayloads(){
    for(byte[] p:new byte[][]{{0},{1},{1,15,0},{2,(byte)254,1},{3,1,1},{3,15,0}}){ControlWire.Command c=ControlWire.decode(deviceControl(17,p));assertEquals(17,c.operation);assertEquals(0,c.target);assertEquals(15,c.expectedMainId);assertEquals(123,c.expectedMainTerm);}
    for(byte[] p:new byte[][]{{2},{1,0,1},{1,16,1},{2,(byte)255,1},{4,1,1},{3,0,1},{3,16,1},{3,1,2},{2,3,2},{1,2}})assertThrows(IllegalArgumentException.class,()->ControlWire.decode(deviceControl(17,p)));
    assertEquals(18,ControlWire.decode(deviceControl(18,new byte[]{(byte)254,(byte)240})).operation);
    for(byte[] p:new byte[][]{{0,16},{3,17},{3}})assertThrows(IllegalArgumentException.class,()->ControlWire.decode(deviceControl(18,p)));
    assertEquals(19,ControlWire.decode(deviceControl(19,new byte[]{1})).operation);assertThrows(IllegalArgumentException.class,()->ControlWire.decode(deviceControl(19,new byte[]{2})));
    for(int operation:new int[]{17,18,19}){byte[] b=deviceControl(operation,operation==18?new byte[]{3,16}:new byte[]{1});b[3]=3;seal(b);assertThrows(IllegalArgumentException.class,()->ControlWire.decode(b));}
  }
  @Test public void testAndIdleColorReportsRequire411AndFreshKnownFields()throws Exception{
    byte[] b=monitor5();u16(b,14,411);for(int i=0;i<48;i++){int at=168+i*96;u16(b,at+6,411);b[at+3]=28;}
    int at=168+15*96;u32(b,at+16,ControlWire.u32(b,at+16)|8192|16384|32768|(112L<<24));seal(b);Map<String,Object> data=MonitorWire.decode(b);
    assertEquals(true,data.get("testMode"));Map<?,?> target=(Map<?,?>)((List<?>)data.get("devices")).get(15);assertEquals(112L,target.get("idleHue"));assertEquals(16L,target.get("hue"));assertEquals(true,target.get("testDark"));
    byte[] old=b.clone();u16(old,14,410);seal(old);assertThrows(IllegalArgumentException.class,()->MonitorWire.decode(old));
    byte[] unknown=b.clone();u16(unknown,at+6,410);seal(unknown);target=(Map<?,?>)((List<?>)MonitorWire.decode(unknown).get("devices")).get(15);assertNull(target.get("testMode"));assertNull(target.get("idleHue"));assertNull(target.get("testDark"));
    for(long status:new long[]{(ControlWire.u32(b,at+16)&~8192L),(ControlWire.u32(b,at+16)&~32768L),(ControlWire.u32(b,at+16)&0xffffffL)|(1L<<24)}){byte[] invalid=b.clone();u32(invalid,at+16,status);seal(invalid);assertThrows(IllegalArgumentException.class,()->MonitorWire.decode(invalid));}
  }
}
