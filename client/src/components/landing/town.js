import { Shape } from 'three';
import { model } from './shapes';

const paper = '#fff9e7', teal = '#097e79', dark = '#1d4051', gold = '#ffb52e', scarlet = '#fa6339';

export function neighbourhood() {
  const { box, ball, cylinder, line, shade, finish } = model();
  // A floating block with two perpendicular streets. +Z is the front of the shops.
  box('#308d80', 0, -.47, 0, 10.66, .46, 9.06, .22);
  box('#e9e2c9', 0, -.24, 0, 10.8, .43, 9.2, .18);
  box('#8fca79', 0, -.07, 0, 10.73, .17, 9.15, .08);
  box('#728699', 0, .023, 1.32, 10.68, .05, 1.92);
  box('#728699', 1.31, .024, 0, 1.92, .05, 9.1);
  for (const curb of [.25, 2.39]) {
    for (const [a,b] of [[-5.32, .35], [2.27, 5.32]]) {
      box('#fff1d6', (a+b)/2, .05, curb, b-a, .15, .23, .035);
      const end = b > 5 ? b-.8 : b, start = a < -5 ? a+.8 : a;
      box('#fff1d6', curb, .05, (start+end)/2, .23, .15, end-start, .035);
    }
  }
  for (let i = -5; i <= 5; i += .72) {
    if (i < -.84 || i > 3.31) {
      box(paper, i, .055, 1.32, .36, .012, .055);
      if (Math.abs(i) < 4.33) box(paper, 1.31, .056, i, .055, .012, .36);
    }
  }
  for (let i = 0; i < 7; i++) {
    const pos = .57 + i * .25;
    for (const n of [-.29, 2.92]) {
      box(paper, n, .058, pos, .43, .013, .125);
      box(paper, pos, .058, n, .125, .013, .43);
    }
  }

  function tree(x, z, h, color = '#55a646', style = 0) {
    shade(x, .022, z, h * .45, h * .32, .35);
    cylinder('#935733', x, h * .32, z, .05 * h, h * .64, h * .032, 10);
    if (style === 1) {
      ball(color, x, h * .66, z, h * .16, h * .42, h * .16);
    } else {
      for (const [dx, dy, dz, r] of [[0, .8, 0, .3], [-.17, .61, .01, .216], [.18, .62, -.02, .23], [0, .65, .18, .19]]) {
        ball(color, x + dx * h, dy * h, z + dz * h, h * r, h * r * 1.06, h * r);
      }
    }
  }
  function hedge(x, z, w, d) {
    box('#488a46', x, .15, z, w, .3, d, .12);
    box('#85c051', x, .28, z, w, .16, d, .08);
  }
  function lamp(x, z) {
    cylinder(dark, x, .58, z, .034, 1.14);
    cylinder(teal, x, .19, z, .08, .27, .065);
    cylinder(dark, x, 1.12, z, .095, .08, .13);
    ball('#fff3b5', x, 1.29, z, .116, .16, .116);
    cylinder(teal, x, 1.44, z, .162, .112, .04);
    ball(gold, x, 1.515, z, .04);
  }
  // Sandstone civic hall, verandas, cupola and a clock.
  const cx = -2.52;
  box('#e6dabf', cx, .067, -1.94, 4.32, .13, 4.12, .06);
  shade(cx, .139, -1.94, 2.3, 2, .55);
  box('#ec9055', cx, 1.32, -2.28, 3.8, 2.36, 2.14, .07);
  for (const y of [.3, 1.36, 2.42, 2.63]) box(paper, cx, y, -2.28, 3.97, .14, 2.28, .045);
  for (let i = 0; i < 7; i++) {
    const x = cx + (i - 3) * .514;
    for (const y of [.85, 1.9]) {
      box(dark, x, y, -1.2, .32, .6, .04, .02);
      cylinder(dark, x, y + .28, -1.2, .16, .048).rotation.x = Math.PI / 2;
      box('#efba7e', x, y - .02, -1.165, .028, .62, .028);
    }
  }
  for (const z of [-1.68, -2.28, -2.88]) {
    for (const y of [.85, 1.9]) {
      box(paper, cx + 1.91, y, z, .07, .73, .39, .03);
      box(dark, cx + 1.95, y, z, .03, .6, .3);
    }
  }
  for (let i = 0; i < 3; i++) {
    box('#ffedcd', cx, .17 + i * .105, -.24 - i * .16, 2.43 - i * .15, .13, .33, .03);
  }
  for (const dx of [-.86, -.49, .49, .86]) {
    cylinder(paper, cx + dx, 1.47, -.66, .095, 2.05, .082);
    for (const y of [.5, 2.39]) cylinder('#f6ca83', cx + dx, y, -.66, .142, .14);
  }
  box(paper, cx, 2.6, -.87, 2.28, .28, .86, .055);
  box('#c3563b', cx, 2.8, -.87, 2.17, .13, .84, .045);
  box('#ffce8c', cx, 2.97, -2, 1.83, .84, 1.74, .06);
  box(paper, cx, 3.38, -2, 2.02, .13, 1.94, .045);
  cylinder(dark, cx, 3.05, -1.072, .295, .14).rotation.x = Math.PI / 2;
  cylinder(paper, cx, 3.05, -.99, .237, .035).rotation.x = Math.PI / 2;
  for (const [dx, dy] of [[.11,.075],[-.1,.14]]) line(dark, [cx,3.05,-.96], [cx+dx,3.05+dy,-.96], .021);
  cylinder('#197b74', cx, 3.54, -2, .97, .2, .94);
  ball('#2bada0', cx, 3.59, -2, .88, .94, .88);
  cylinder(gold, cx, 4.59, -2, .123, .39, .027);
  ball(gold, cx, 4.82, -2, .073);
  for (const dx of [-1.46, 1.46]) {
    cylinder(paper, cx + dx, 2.84, -1.88, .34, .33);
    ball('#d9623c', cx + dx, 3.0, -1.88, .365, .33, .365);
    cylinder(gold, cx + dx, 3.35, -1.88, .05, .17, .018);
  }
  for (let i = 0; i < 6; i++) {
    tree(-4.84 + i * .93, -3.98, [2.5,1.86,2.62,2.23,2.31,2.38][i], i % 2 ? '#228663' : '#68ac4d', i % 2);
  }
  tree(-4.67, -1.15, 1.92, '#f58584');
  tree(-.38, -1.31, 1.63, '#329853', 1);
  tree(-.44, -2.57, 2.18, '#61ae4f', 1);
  hedge(-4.12,-.26,.96,.4);
  hedge(-.8,-.26,.96,.4);
  // Upper floors, balcony planters and rooftop water tanks.
  function flats(x,z,w,d,levels,color) {
    const h = levels * .83;
    shade(x, .024, z, w * .78, d * .77);
    box(color,x,h/2+.08,z,w,h,d,.06);
    for(let n=0;n<levels;n++) {
      const y = n * .83 + .5;
      for(const side of [-1,1]) {
        box(dark,x+side*w*.217,y,z+d/2,w*.28,.51,.065,.03);
        box(paper,x+side*w*.217,y,z+d/2+.04,.032,.52,.024);
        box('#265468',x+w/2,y,z+side*d*.224,.04,.43,d*.27);
      }
      box(paper,x,y+.38,z,w+.24,.113,d+.33,.04);
      box('#99dfd4',x,y-.16,z+d/2+.107,w+.06,.26,.065,.032);
      box(paper,x,y-.04,z+d/2+.107,w+.1,.05,.075);
      if(n%2) box('#6eb341',x+.25,y,z+d/2+.107,.51,.17,.17,.08);
    }
    box('#ffd596',x,h+.16,z,w-.22,.1,d-.22);
    cylinder('#27495a',x-.25,h+.4,z-.1,.24,.42);
    cylinder('#426471',x-.25,h+.64,z-.1,.25,.06);
  }
  flats(3.03,-3.42,1.36,1.32,5,'#63bbb6');
  flats(4.46,-2.95,1.17,1.87,3,'#ffad45');
  flats(.26,-3.74,1.34,1.21,4,'#ff9975');
  tree(2.81,-1.89,1.84,'#278257',1);
  tree(4.93,-1.76,1.82);

  function shop(x,z,w,d,c,awning) {
    shade(x,.022,z,1.55,1);
    box(c,x,.69,z,w,1.3,d,.055);
    box(paper,x,1.35,z,w+.16,.18,d+.16,.06);
    box(c,x,1.45,z,w-.16,.09,d-.16,.04);
    box(dark,x,.6,z+d/2,w-.23,.92,.06,.028);
    box('#285f71',x+w/2,.69,z,.04,.65,d*.66);
    for (const side of [-1,1]) box(paper,x+side*w*.13,.59,z+d/2+.047,.06,.95,.05);
    for(let i=0;i<9;i++){
      const sx=x+(i-4)*w/9;
      const paint=i%2 ? paper : awning;
      box(paint,sx,1.13,z+d/2+.133,w/9+.005,.08,.46,.027).rotation.x=.42;
      box(paint,sx,1,z+d/2+.319,w/9+.003,.21,.086,.042);
    }
  }
  shop(3.91,-.93,1.92,1.15,'#ffa563','#ef4b3a');
  shop(3.95,3.19,1.78,1.04,'#fbad65',teal);
  tree(2.74,3.47,1.48,'#7fbe36',1);
  tree(5.01,2.88,1.37,'#399554',1);
  hedge(4.34,4.28,1.69,.34);
  // A public garden with a tiered fountain, flowering trees and two benches.
  tree(-4.6,3.45,1.86,'#238855');
  tree(-3.74,3.85,1.54,'#82c849');
  tree(-.45,3.35,1.68,'#ef807b');
  hedge(-1.12,4.23,1.71,.36);
  cylinder('#fff2d6',-2.42,.15,3.45,.83,.23);
  cylinder('#59ccdd',-2.42,.275,3.45,.735,.05);
  cylinder(paper,-2.42,.48,3.45,.15,.43,.083);
  cylinder('#fff2d6',-2.42,.714,3.45,.19,.15,.43);
  ball('#77ddea',-2.42,.813,3.45,.39,.07,.39);
  ball('#53b8d1',-2.42,.97,3.45,.076,.21,.076);
  for (const x of [-3.7,-1.17]){
    for (const side of [-1,1]) box(dark,x+.24*side,.137,2.81,.045,.27,.229);
    box('#cd6939',x,.28,2.81,.67,.07,.27,.026);
    box('#e78344',x,.43,2.94,.67,.2,.067,.02);
  }
  for (const [x,z] of [[-4.85, .11], [-.1,.1], [2.61,.11],[4.85, .11],[-4.16,2.65],[.09,2.67],[2.62,4.26]]) lamp(x,z);
  return finish();
}

export function vehicle(auto) {
  const { box, ball, cylinder, shade, finish } = model();
  const w = auto ? .63 : .72;
  shade(0,.062,0,.94,.48,.65);
  box(dark,0,.21,0,1.16,.19,w,.08);
  box(auto ? '#079052' : paper,0,.34,0,1.27,.28,w,.1);
  box('#244054',auto ? -.05 : 0,auto ? .647 : .501,0,auto ? 1.12 : .86,auto ? .5 : .33,w-.04,.105);
  box(auto ? gold : paper,auto ? -.085 : -.025,auto ? .887 : .657,0,auto ? 1.1 : .69,.147,w+.02,.068);
  for(const side of [-1,1]){
    for(const x of [-.405,.405]){
      cylinder('#18252b',x,.213,side*w*.47,.156,.088,.156,16).rotation.x=Math.PI/2;
      cylinder('#b9c8bc',x,.213,side*w*.47,.079,.1,.079,16).rotation.x=Math.PI/2;
    }
    ball('#fff1b3',.618,.335,side*.195,.04,.07,.067);
    box('#ed4633',-.621,.36,side*.19,.03,.107,.113,.013);
    box(auto ? gold : paper, .05,.621,side*w*.474,.058,.39,.044);
    if (auto) {
      box(gold,-.49,.61,side*.306,.19,.44,.04);
      box(gold,.414,.632,side*.292,.069,.414,.052,.024).rotation.z=.18;
      box('#369fb5',.503,.65,0,.04,.279,.456,.02).rotation.z=.2;
    }
  }
  if (auto) box(gold,.557,.453,0,.15,.107,.61,.04);
  return finish();
}

export function pin() {
  const { ball, cylinder, relief, finish }=model();
  const contour=new Shape();
  contour.moveTo(0,-1.37);
  contour.bezierCurveTo(-.26,-.96,-.94,-.32,-.94,.24);
  contour.bezierCurveTo(-.94,1.51,.94,1.51,.94,.24);
  contour.bezierCurveTo(.94,-.32,.26,-.96,0,-1.37);
  relief('#ff5425',contour,0,0,-.148,.296,.085);
  cylinder('#e4481b',0,.247,.23,.594,.08).rotation.x=Math.PI/2;
  ball('#fffef5',0,.247,.269,.524,.079,.524).rotation.x=Math.PI/2;
  return finish();
}
