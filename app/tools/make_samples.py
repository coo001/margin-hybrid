"""Synthetic homework sample generator for Margin.
All pages are rendered from handwriting-style system fonts onto a generated paper texture.
No real student work is used. Student names are made-up placeholders."""
import json, random, os
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageChops
SUP='/System/Library/Fonts/Supplemental/'
FONTS={'bradley':(SUP+'Bradley Hand Bold.ttf',0),'noteworthy':('/System/Library/Fonts/Noteworthy.ttc',0),
       'chalk':(SUP+'Chalkboard.ttc',0),'marker':(SUP+'MarkerFelt.ttc',0),'comic':(SUP+'Comic Sans MS.ttf',0)}
def F(k,s):
    p,i=FONTS[k]; return ImageFont.truetype(p,s,index=i)
PRINT=lambda s: ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc',s)
# (question text, work lines, student's final answer, correct answer, topic)
P=[
 # tier 1: clear integers
 [("Solve: 3x + 5 = 20",["3x = 20 - 5","3x = 15"],"x = 5","5","linear_equations"),
  ("Solve: 2(x - 4) = 10",["x - 4 = 5"],"x = 9","9","linear_equations"),
  ("Evaluate: 7 * 8 - 6",["56 - 6"],"50","50","arithmetic")],
 [("Solve: 5x - 7 = 18",["5x = 25"],"x = 5","5","linear_equations"),
  ("Solve: x / 3 + 2 = 6",["x / 3 = 4"],"x = 12","12","linear_equations"),
  ("Evaluate: 4^2 + 3^2",["16 + 9"],"25","25","arithmetic")],
 [("Solve: 4x + 9 = 33",["4x = 24"],"x = 8","6","linear_equations"),
  ("Evaluate: 12 * 12",["120 + 24"],"144","144","arithmetic"),
  ("Solve: 6x = 54",[],"x = 9","9","linear_equations")],
 [("Find the area of a 7 by 9 rectangle",["7 * 9"],"63","63","geometry"),
  ("Solve: 10 - x = 3",["x = 10 - 3"],"x = 7","7","linear_equations"),
  ("Evaluate: 100 - 37",[],"73","63","arithmetic")],
 # tier 2: negatives, fractions, decimals
 [("Solve: 2x + 9 = 1",["2x = 1 - 9","2x = -8"],"x = -4","-4","linear_equations"),
  ("Solve: 3x = 2",[],"x = 2/3","2/3","fractions"),
  ("Evaluate: -6 + 2 * (-5)",["-6 - 10"],"-16","-16","arithmetic")],
 [("Simplify: 6/8",["divide by 2"],"3/4","3/4","fractions"),
  ("Solve: 4x - 1 = 2",["4x = 3"],"x = 3/4","3/4","fractions"),
  ("Solve: x + 7 = 2",[],"x = 5","-5","linear_equations")],
 [("Evaluate: 1/2 + 1/3",["3/6 + 2/6"],"5/6","5/6","fractions"),
  ("Evaluate: 0.5 * 0.3",[],"0.15","0.15","arithmetic"),
  ("Solve: -3x = 12",["x = 12 / (-3)"],"x = -4","-4","linear_equations")],
 [("Solve: x^2 = 49, x > 0",[],"x = 7","7","quadratics"),
  ("Solve: 2x - 5 = -11",["2x = -6"],"x = 3","-3","linear_equations"),
  ("Evaluate: 3/4 - 1/4",["2/4"],"1/2","1/2","fractions")],
 # tier 3: messy (cross-outs, tilt, blur, shadow)
 [("Solve: 7x - 4 = 3x + 12",["7x - 3x = 12 + 4","4x = 16"],"x = 4","4","linear_equations"),
  ("Solve: x^2 - 5x + 6 = 0 (larger root)",["(x - 2)(x - 3) = 0"],"x = 3","3","quadratics"),
  ("Evaluate: 2.5 + 1.75",[],"4.25","4.25","arithmetic")],
 [("Solve: 5 - 2x = 11",["-2x = 6"],"x = -3","-3","linear_equations"),
  ("Simplify: 9/12",[],"3/4","3/4","fractions"),
  ("Solve: 3(x + 2) = 4x - 1",["3x + 6 = 4x - 1"],"x = 5","7","linear_equations")],
]
STYLE=[('comic',1,0),('chalk',1,0),('noteworthy',1,0),('bradley',1,0),('bradley',2,0),('noteworthy',2,0),('marker',2,0),('chalk',2,0),('bradley',3,1),('noteworthy',3,1)]
NAMES=['Sample Student A','Sample Student B','Sample Student C','Sample Student D','Sample Student E']
def paper(w,h,rng):
    base=Image.new('RGB',(w,h),(247,244,236))
    noise=Image.effect_noise((w,h),9).convert('RGB')
    img=ImageChops.multiply(base,ImageChops.add(noise,Image.new('RGB',(w,h),(118,118,118))))
    return img
def jit(d,xy,text,font,rng,fill,j=2):
    x,y=xy
    for ch in text:
        d.text((x+rng.uniform(-j/2,j/2),y+rng.uniform(-j,j)),ch,font=font,fill=fill)
        x+=d.textlength(ch,font=font)+rng.uniform(-0.5,1.2)
    return x
def page(i,rng):
    W,H=1200,1500; fk,tier,messy=STYLE[i]; img=paper(W,H,rng); d=ImageDraw.Draw(img)
    for y in range(210,H-40,62): d.line((60,y,W-60,y),fill=(196,208,224),width=2)
    d.line((120,40,120,H-40),fill=(232,180,180),width=2)
    ink=rng.choice([(28,36,96),(30,30,34),(20,40,110)])
    d.text((140,60),"Homework Set 4",font=PRINT(40),fill=(40,40,40))
    d.text((140,120),"Name:",font=PRINT(30),fill=(40,40,40))
    jit(d,(240,108),NAMES[i%5],F(fk,40),rng,ink)
    meta={'file':f'hw{i+1:02d}.jpg','tier':tier,'font':fk,'student':f'S{i%5+1:02d}','name_box':[120,100,W-60,170],'problems':[]}
    y=215
    for q,(text,work,ans,key,topic) in enumerate(P[i],1):
        top=y
        d.text((140,y+8),f"Q{q}. {text}",font=PRINT(32),fill=(30,30,30)); y+=62
        for wl in work:
            jit(d,(190+rng.randint(-10,25),y+2),wl,F(fk,44),rng,ink,3 if messy else 2); y+=62
        if messy and q!=2:   # crossed-out wrong attempt before the answer
            xe=jit(d,(190,y+2),"x = 1"+str(rng.randint(1,9)),F(fk,44),rng,ink,3)
            d.line((185,y+34,xe+5,y+22),fill=ink,width=4); y+=62
        d.text((140,y+10),"Answer:",font=PRINT(30),fill=(30,30,30))
        bx=(270,y-2,640,y+58); d.rectangle(bx,outline=(90,90,90),width=2)
        jit(d,(290+rng.randint(0,30),y+2),ans,F(fk,46),rng,ink,3 if messy else 2); y+=62+62
        meta['problems'].append({'q':q,'question':text,'student_answer':ans.replace('x = ',''),'answer_key':key,'topic':topic,'region':[60,top-6,W-60,y-50]})
    # photo effects
    if tier>=2:
        sh=Image.linear_gradient('L').resize((W,H)).rotate(rng.choice([35,120,200]),expand=False)
        img=ImageChops.multiply(img,Image.merge('RGB',[sh.point(lambda v:215+v*40//255)]*3))
    if messy:
        img=img.rotate(rng.uniform(-3.5,3.5),resample=Image.BICUBIC,fillcolor=(120,110,100)).filter(ImageFilter.GaussianBlur(1.3))
        meta['rotated']=True
    else: img=img.filter(ImageFilter.GaussianBlur(0.5))
    img.save(f'public/samples/hw{i+1:02d}.jpg',quality=72 if tier>=2 else 85)
    return meta
rng=random.Random(4); out=[page(i,rng) for i in range(10)]
json.dump({'note':'Synthetic sample data - no real student work. Rendered from handwriting-style fonts by tools/make_samples.py.','pages':out},open('public/samples/manifest.json','w'),indent=1)
print(len(out),'pages',sum(len(p['problems']) for p in out),'answers')
