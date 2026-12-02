import {LCD_ICONS} from './lcd-icons.mjs';
import {esc} from './model.mjs';
export function pixelGlyph(icon){
  const pixels=icon.rows.flatMap((row,y)=>Array.from({length:5},(_,x)=>'<rect x="'+x+'" y="'+y+'" width=".84" height=".84" class="'+(row&(1<<(4-x))?'pixel-on':'pixel-off')+'"/>')).join('');
  return '<svg class="lcd-pixel-glyph" viewBox="0 0 5 8" shape-rendering="crispEdges" role="img" aria-label="'+esc(icon.label)+'">'+pixels+'</svg>';
}
export function lcdIconLegend(){return LCD_ICONS.map(icon=>'<div class="lcd-legend-item">'+pixelGlyph(icon)+'<div><strong>'+esc(icon.label)+'</strong><p>'+esc(icon.meaning)+'</p><small>'+esc(icon.position)+'</small></div></div>').join('');}
