import { _decorator, Component, Node, UITransform, Canvas, Camera, Color, Graphics, Label, Mask, view, screen, profiler, ResolutionPolicy, Layers, EventTouch, EventMouse, Vec3, sys, game, Game, BlockInputEvents, AudioSource, AudioClip, resources } from 'cc';
import { BattleModel, RULES, guardPost, PlotKind, PLOT_NAMES, HERO_KINDS, HeroKind, TRAINING_COST } from '../战斗/BattleModel';
import { UNIT_DATA, unitData } from '../数据/UnitData';
import { CityCell, DEFAULT_FARM, project, unproject, farmPlacementError, isHall, isRoad, inFarm } from '../城市/CityLayout';
import { ENCOUNTERS, PLAYABLE_ROUNDS } from '../战斗/MonsterWaves';
import { TOWN_NODES, FARM_LEVELS } from '../城市/TownDesign';
import { TECHNOLOGIES } from '../城市/TechnologyData';
import { BuildingArt, BuildingKind } from './BuildingArt';
import { UnitArt, UnitVisualKey } from './UnitArt';
import { MapViewport, MapPoint } from './MapViewport';

const { ccclass } = _decorator;
const SAVE_KEY = 'frontier-prototype-save-v1';
const C = { ink: '#27392d', parchment: '#f0dfb6', gold: '#efc66a', forest: '#193d32', green: '#466e48', muted: '#b7c8a5', white: '#fff5da' };

@ccclass('BattleView')
export class BattleView extends Component {
  private model = new BattleModel();
  private canvas!: Node;
  private safeUi!: Node;
  private art!: Graphics;
  private units!: Graphics;
  private hud!: Label;
  private hint!: Label;
  private roundButton!: Label;
  private cityPanel!: Node;
  private cityArt!: Graphics;
  private buildingArt!: BuildingArt;
  private unitArt!: UnitArt;
  private unitSprites = new Map<number, Node>();
  private unitSpriteLayer!: Node;
  private cityHallImage!: Node;
  private cityFarmImage!: Node;
  private extraFarmImages: Node[] = [];
  private catalog!: Node;
  private catalogFeedback!:Label;
  private catalogButtons:{kind:PlotKind;label:Label}[]=[];
  private recruitButtons:{kind:string;label:Label}[]=[];
  private heroButtons:{kind:HeroKind;label:Label}[]=[];
  private trainButton!:Label;
  private researchPanel!:Node;
  private researchButtons:{id:string;label:Label}[]=[];
  private researchFeedback!:Label;
  private researchTitle!:Label;
  private researchDesc='';
  private bgm!:AudioSource;
  private bgmClips:Partial<Record<number,AudioClip>>={};
  private bgmRound=0;
  private roster!: Node;
  private rosterButtons: Label[] = [];
  private rosterFeedback!:Label;
  private rosterSelected = 0;
  private hospital!:Node;
  private hospitalPatients:Label[]=[];
  private hospitalFeedback!:Label;
  private hospitalTitle!:Label;
  private hospitalAll!:Label;
  private selectedPlot = 0;
  private selectedBuild: PlotKind = 'farm';
  private battleHallImage!: Node;
  private artStatus!: Label;
  private battleBar!: Node;
  private battleTitle!: Node;
  private battlefield!: Node;
  private cityInfo!: Label;
  private cityFeedback!: Label;
  private upgradeLabel!: Label;
  private farmChoice!: Label;
  private buildLabel!: Label;
  private cityTool!: Label;
  private portrait!: Node;
  private modal!: Node;
  private selected = 0;
  private lastTap = 0;
  private cityOpen = false;
  private farmSelected = false;
  private citySelection: 'hall' | 'farm' | 'ground' = 'hall';
  private farmCandidate: CityCell = { ...DEFAULT_FARM };
  private cityView = new MapViewport({ x: 750, y: 400 });
  private battleView = new MapViewport({ x: 600, y: 280 });
  private cityWorld!: Node;
  private battleWorld!: Node;
  private battleReset!: Label;
  private accumulator = 0;
  private saveClock = 0;
  private hidden = false;
  private storageFailed = false;
  private lastHud = '';

  onLoad(): void {
    profiler.hideStats();
    view.setDesignResolutionSize(1280, 720, ResolutionPolicy.SHOW_ALL);
    try {
      const raw = sys.localStorage.getItem(SAVE_KEY);
      if (raw) {
        const loaded = BattleModel.load(JSON.parse(raw));
        if (loaded) this.model = loaded;
        else this.model.message = '旧存档无效，已开启新旅程；不会读取不完整的战斗状态。';
      }
    } catch { this.storageFailed = true; }
    this.bgm=this.node.addComponent(AudioSource);this.bgm.loop=true;
    resources.load('音乐/哥布林之王',AudioClip,(err:Error|null,clip:AudioClip)=>{if(!err&&clip){this.bgmClips[16]=clip;this.updateBgm();}});
    resources.load('音乐/无头骑士',AudioClip,(err:Error|null,clip:AudioClip)=>{if(!err&&clip){this.bgmClips[32]=clip;this.updateBgm();}});
    this.createScene();
    this.buildingArt = new BuildingArt(() => { if (this.isValid) this.refresh(); });
    this.unitArt = new UnitArt(() => { if (this.isValid) this.refresh(); });
    game.on(Game.EVENT_HIDE, this.onHide, this);
    game.on(Game.EVENT_SHOW, this.onShow, this);
    this.refresh();
  }
  onDestroy(): void {
    this.buildingArt?.dispose();
    this.unitArt?.dispose();
    this.persist();
    game.off(Game.EVENT_HIDE, this.onHide, this);
    game.off(Game.EVENT_SHOW, this.onShow, this);
  }
  private onHide(): void { this.hidden = true; this.cityView.cancel(); this.battleView.cancel(); this.persist(); }
  private onShow(): void { this.hidden = false; this.accumulator = 0; }
  private node2D(name: string, parent: Node, x = 0, y = 0, w = 0, h = 0): Node {
    const n = new Node(name); n.layer = Layers.Enum.UI_2D; parent.addChild(n);
    n.setPosition(x, y); n.addComponent(UITransform).setContentSize(w, h); return n;
  }
  private graphics(name: string, parent: Node): Graphics { return this.node2D(name, parent).addComponent(Graphics); }
  private text(parent: Node, value: string, x: number, y: number, w: number, h: number, size = 32, color = C.white): Label {
    const n = this.node2D('文字', parent, x, y, w, h); const label = n.addComponent(Label);
    label.string = value; label.fontSize = size; label.lineHeight = size + 9; label.color = new Color(color);
    label.horizontalAlign = Label.HorizontalAlign.CENTER; label.verticalAlign = Label.VerticalAlign.CENTER;
    label.overflow = Label.Overflow.SHRINK; label.enableWrapText = true; return label;
  }
  private rect(g: Graphics, x: number, y: number, w: number, h: number, fill: string, r = 12): void {
    g.fillColor = new Color(fill); g.roundRect(x, y, w, h, r); g.fill();
  }
  private ellipse(g: Graphics, x: number, y: number, rx: number, ry: number, fill: string): void {
    g.fillColor = new Color(fill); g.ellipse(x, y, rx, ry); g.fill();
  }
  private line(g: Graphics, x1: number, y1: number, x2: number, y2: number, color: string, width = 3): void {
    g.strokeColor = new Color(color); g.lineWidth = width; g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
  }
  private button(parent: Node, title: string, x: number, y: number, w: number, action: () => void, primary = false): Label {
    const n = this.node2D(title, parent, x, y, w, 88);
    const g = n.addComponent(Graphics);
    this.rect(g, -w / 2, -44, w, 88, C.ink, 15);
    this.rect(g, -w / 2 + 3, -38, w - 6, 79, primary ? C.gold : C.parchment, 12);
    const label = this.text(n, title, 0, 2, w - 18, 72, 32, C.ink);
    let blocked = false;
    n.on(Node.EventType.TOUCH_START, (e: EventTouch) => { blocked = this.cityView.active || this.battleView.active || e.getAllTouches().length > 1; });
    n.on(Node.EventType.TOUCH_END, (e: EventTouch) => { e.propagationStopped = true; if (blocked || e.getAllTouches().length > 1) return; this.cityView.cancel(); this.battleView.cancel(); action(); this.refresh(); this.persist(); });
    return label;
  }
  private createScene(): void {
    this.canvas = this.node2D('游戏界面', this.node, 0, 0, 1280, 720);
    const cameraNode = this.node2D('界面相机', this.node);
    cameraNode.setPosition(0, 0, 1000);
    const camera = cameraNode.addComponent(Camera);
    camera.projection = Camera.ProjectionType.ORTHO; camera.orthoHeight = 360;
    camera.near = 0.1; camera.far = 2000; camera.visibility = Layers.Enum.UI_2D;
    camera.clearColor = new Color(C.forest);
    const canvas = this.canvas.addComponent(Canvas); canvas.cameraComponent = camera;
    const battleViewport = this.node2D('战场地图视口', this.canvas, 0, 0, 1280, 450);
    battleViewport.addComponent(Mask).type = Mask.Type.GRAPHICS_RECT;
    this.battleWorld = this.node2D('战场镜头内容', battleViewport);
    this.art = this.graphics('草原与城市占位', this.battleWorld);
    this.drawLandscape();
    this.battleHallImage = BuildingArt.createNode(this.battleWorld, '战场主城美术');
    this.units = this.graphics('战斗单位占位', this.battleWorld);
    this.unitSpriteLayer = this.node2D('单位美术层', this.battleWorld, 0, 0);
    this.units.node.setSiblingIndex(this.unitSpriteLayer.getSiblingIndex() + 1);
    this.battlefield = this.node2D('战场触控', this.canvas, 0, 0, 1200, 450);
    this.bindMapInput(this.battlefield, this.battleWorld, this.battleView, p => this.tapBattlefield(p));
    this.safeUi = this.node2D('安全区界面', this.canvas, 0, 0, 1280, 720);
    const header = this.graphics('顶部信息底板', this.safeUi);
    this.rect(header, -616, 244, 1232, 92, C.forest);
    this.hud = this.text(this.safeUi, '', 0, 294, 1160, 70, 32);
    this.battleTitle = this.node2D('战场标题', this.safeUi);
    this.text(this.battleTitle, '蛮荒开拓 · 32回合阶段1', -390, 218, 440, 40, 28, C.parchment);
    this.artStatus = this.text(this.battleTitle, '建筑美术加载中', 390, 218, 440, 40, 26, C.muted);
    const reset = this.node2D('战场视角归中', this.battleTitle, 0, 211, 210, 56);
    this.rect(reset.addComponent(Graphics), -105, -28, 210, 56, C.parchment);
    this.battleReset = this.text(reset, '归中 · 100%', 0, 0, 200, 50, 26, C.ink);
    reset.on(Node.EventType.TOUCH_END, (e: EventTouch) => { e.propagationStopped = true; if (this.battleView.active) return; this.battleView.reset(); this.applyMapViews(); });
    this.hint = this.text(this.safeUi, '', 0, -211, 1150, 76, 29, C.white);
    this.battleBar = this.node2D('战场操作栏', this.safeUi);
    this.button(this.battleBar, '进入主城', -500, -292, 230, () => { this.cityOpen = true; });
    this.button(this.battleBar, '部队 · 招募', -255, -292, 260, () => { this.rosterSelected=0; this.roster.active=true; });
    this.button(this.battleBar, '科技研究', -10, -292, 230, () => { this.researchPanel.active=true; });
    this.button(this.battleBar, '设置', 205, -292, 170, () => { this.modal.active = true; });
    this.roundButton = this.button(this.battleBar, '迎敌', 450, -292, 280, () => {
      if (this.model.state.phase === 'defeat') this.model.retry(); else this.model.startRound();
    }, true);
    this.createCity(); this.createCampPanels(); this.createResearchPanel(); this.createSettings();
    this.portrait = this.node2D('请横屏', this.canvas, 0, 0, 1280, 720);
    const pg = this.portrait.addComponent(Graphics); this.rect(pg, -640, -360, 1280, 720, C.forest, 0);
    this.portrait.addComponent(BlockInputEvents);
    this.text(this.portrait, '请将手机横过来\n\n战斗已暂停，恢复横屏后继续', 0, 0, 1060, 280, 42);
    this.portrait.active = false;
  }
  private createCity(): void {
    this.cityPanel = this.node2D('城镇建设地图', this.safeUi, 0, -50, 1280, 580);
    this.cityPanel.addComponent(BlockInputEvents);
    const bg = this.cityPanel.addComponent(Graphics);
    this.rect(bg, -640, -300, 1280, 590, '#647b50', 0);
    const mapViewport = this.node2D('城镇地图视口', this.cityPanel, 0, 35, 1280, 370);
    mapViewport.addComponent(Mask).type = Mask.Type.GRAPHICS_RECT;
    this.cityWorld = this.node2D('城镇镜头内容', mapViewport);
    this.cityArt = this.graphics('倾斜俯视城镇', this.cityWorld);
    this.cityArt.node.setPosition(0, -35);
    const buildingLayer = this.node2D('城内建筑美术', this.cityWorld, 0, -35);
    this.cityHallImage = BuildingArt.createNode(buildingLayer, '城内主城美术');
    this.cityFarmImage = BuildingArt.createNode(buildingLayer, '城内农田美术');
    const mapInput = this.node2D('城内地图触控', this.cityPanel, 0, 35, 1280, 370);
    this.bindMapInput(mapInput, this.cityWorld, this.cityView, p => {
      // 图片和地块在镜头内容中有-35的布局偏移，点击还原到同一绘制坐标。
      const local = { x: p.x, y: p.y + 35 };
      const tile = unproject(local.x, local.y - 30);
      const hall = this.cityPoint(0, 0);
      const hitHall = Math.abs(local.x - hall.x) < 88 && local.y > hall.y - 42 && local.y < hall.y + 145;
      if (this.farmSelected) {
        this.farmCandidate = tile;
        this.model.message = this.model.placementError(tile) || '位置可用，点击确认建设。';
      } else if (hitHall || isHall(tile.col, tile.row)) { this.citySelection = 'hall'; this.selectedPlot=0; }
      else {
        const plot=this.model.plots.find(p=>inFarm(tile.col,tile.row,p));
        this.selectedPlot=plot?.id??0;this.citySelection=plot?'farm':'ground';
      }
      this.refresh();
    });
    this.text(this.cityPanel, '开拓领地 · 城镇建设', -425, 246, 410, 58, 34);
    this.cityTool = this.button(this.cityPanel, '视角归中', 165, 246, 260, () => {
      if (this.farmSelected) { this.farmSelected = false; this.model.message = '已取消选址，没有扣除铜币。'; }
      else { this.cityView.reset(); this.applyMapViews(); }
    });
    this.button(this.cityPanel, '返回战场', 475, 246, 280, () => { this.cityOpen = false; this.farmSelected = false; });
    const dock = this.graphics('底部建设栏', this.cityPanel);
    this.rect(dock, -620, -260, 1240, 126, '#243b30', 12);
    this.cityInfo = this.text(this.cityPanel, '', -430, -197, 340, 114, 29);
    this.upgradeLabel = this.button(this.cityPanel, '主城升级', -83, -198, 290, () => {
      this.model.upgrade(); this.citySelection='hall';this.selectedPlot=0;
    }, true);
    this.farmChoice = this.button(this.cityPanel, '建造目录', 220, -198, 280, () => { this.catalog.active=true;this.model.message='房屋解锁农田与医院；兵营需要营地。除农田外，每种建筑仅限一座。'; });
    this.buildLabel = this.button(this.cityPanel, '城池概况', 500, -198, 240, () => {
      if(this.farmSelected){
        if(this.model.build(this.selectedBuild,this.farmCandidate)){this.farmSelected=false;this.selectedPlot=this.model.plots[this.model.plots.length-1].id;this.citySelection='farm';}
        return;
      }
      const plot=this.model.plots.find(p=>p.id===this.selectedPlot);
      if(!plot){if(!this.model.repairCity())this.model.message=this.model.activeCombat?'交战期间不能修缮城池。':this.model.repairCost?'修缮需要'+this.model.repairCost+'铜币。':'城池耐久已满。';return;}
      if(plot.kind==='farm'){
        if(!this.model.upgradeFarm(plot.id))this.model.message='二级农田需小型营地+30铜，三级需定居点+120铜。';
      }else if(plot.kind==='hospital')this.hospital.active=true;
      else if(plot.kind==='researchTower')this.researchPanel.active=true;
      else if(plot.kind==='tavern'||plot.kind==='trainingCamp'){this.rosterSelected=0;this.roster.active=true;}
      else if(plot.kind==='mageTower')this.model.recruit('mage');
      else this.model.recruit(plot.kind==='militiaCamp'?'militia':'archer');
    }, true);
    this.cityFeedback = this.text(this.cityPanel, '', 0, -278, 1200, 42, 28);
    this.cityPanel.active = false;
  }
  private createCampPanels():void {
    this.catalog=this.node2D('建设目录',this.safeUi,0,0,1200,620);this.catalog.addComponent(BlockInputEvents);
    this.rect(this.catalog.addComponent(Graphics),-600,-310,1200,620,C.forest,20);
    this.text(this.catalog,'选择建筑 · 预览网格后确认建设',0,260,1000,70,36);
    const choices:PlotKind[]=['farm','hospital','militiaCamp','archerCamp','tavern','researchTower','trainingCamp','mageTower'];
    choices.forEach((kind,i)=>{
      const x=i%2===0?-280:280,y=170-Math.floor(i/2)*95;
      const label=this.button(this.catalog,PLOT_NAMES[kind],x,y,500,()=>{
        const error=this.model.buildingError(kind);if(error){this.model.message=error;return;}
        this.selectedBuild=kind;this.farmSelected=true;this.farmCandidate={...DEFAULT_FARM};this.catalog.active=false;
        this.model.message='请选择空地：绿色可建，红色受阻，确认前不扣费。';
      });
      this.catalogButtons.push({kind,label});
    });
    this.catalogFeedback=this.text(this.catalog,'',0,-185,1080,70,25,C.parchment);
    this.button(this.catalog,'返回建设',0,-260,360,()=>{this.catalog.active=false;});this.catalog.active=false;
    this.roster=this.node2D('驻军名册',this.safeUi,0,0,1200,700);this.roster.addComponent(BlockInputEvents);
    this.rect(this.roster.addComponent(Graphics),-600,-350,1200,700,C.forest,20);
    this.text(this.roster,'驻军名册 · 点士兵选中，再点确认遣散；训练按钮升级选中士兵',0,315,1120,60,30);
    for(let i=0;i<10;i++)this.rosterButtons.push(this.button(this.roster,'空位',-460+(i%5)*230,225-Math.floor(i/5)*95,215,()=>{
      const unit=this.model.guards[i];if(!unit)return;
      if(this.model.activeCombat){this.model.message='交战期间不能遣散驻军。';return;}
      if(this.rosterSelected===unit.id){this.model.dismiss(unit.id);this.rosterSelected=0;}
      else{this.rosterSelected=unit.id;this.model.message='已选中'+unitData(unit.kind).name+'：可训练进阶，再次点击确认遣散（英雄不可遣散）。';}
    }));
    const recruitRow:(string)[]=['guard','militia','archer','medic','mage'];
    recruitRow.forEach((kind,i)=>{
      const label=this.button(this.roster,unitData(kind as never).name,-460+i*230,35,215,()=>{this.model.recruit(kind as never);});
      this.recruitButtons.push({kind,label});
    });
    const veteranRow:(string)[]=['veteranMilitia','veteranArcher','guardCaptain'];
    veteranRow.forEach((kind,i)=>{
      const label=this.button(this.roster,unitData(kind as never).name,-460+i*230,-60,215,()=>{this.model.recruit(kind as never);});
      this.recruitButtons.push({kind,label});
    });
    this.trainButton=this.button(this.roster,'训练选中 · '+TRAINING_COST+'铜',230,-60,430,()=>{this.model.trainUnit(this.rosterSelected);},true);
    HERO_KINDS.forEach((kind,i)=>{
      const label=this.button(this.roster,unitData(kind).name,-330+i*330,-155,300,()=>{this.model.recruitHero(kind);},true);
      this.heroButtons.push({kind,label});
    });
    this.rosterFeedback=this.text(this.roster,'阵亡不会自动补员；存活士兵保留血量。遣散不返还招募费。',0,-230,1100,55,25,C.parchment);
    this.button(this.roster,'返回游戏',0,-305,360,()=>{this.roster.active=false;this.rosterSelected=0;});this.roster.active=false;
    this.hospital=this.node2D('医院治疗',this.safeUi,0,0,1200,600);this.hospital.addComponent(BlockInputEvents);
    this.rect(this.hospital.addComponent(Graphics),-600,-300,1200,600,C.forest,20);
    this.hospitalTitle=this.text(this.hospital,'医院',0,250,1120,60,32);
    for(let i=0;i<10;i++)this.hospitalPatients.push(this.button(this.hospital,'空位',-460+(i%5)*230,145-Math.floor(i/5)*110,215,()=>{
      const patient=this.model.guards[i];if(patient)this.model.treat(patient.id);
    }));
    this.hospitalAll=this.button(this.hospital,'全队治疗',0,-95,520,()=>{this.model.treat();},true);
    this.hospitalFeedback=this.text(this.hospital,'',0,-177,1120,80,26,C.parchment);
    this.button(this.hospital,'返回城内',0,-250,360,()=>{this.hospital.active=false;});this.hospital.active=false;
  }
  private createResearchPanel():void {
    this.researchPanel=this.node2D('科技研究',this.safeUi,0,0,1240,720);this.researchPanel.addComponent(BlockInputEvents);
    this.rect(this.researchPanel.addComponent(Graphics),-620,-360,1240,720,C.forest,20);
    this.researchTitle=this.text(this.researchPanel,'科技研究',0,325,1120,60,34);
    TECHNOLOGIES.forEach((tech,i)=>{
      const x=-380+(i%3)*380,y=262-Math.floor(i/3)*88;
      const label=this.button(this.researchPanel,tech.name,x,y,360,()=>{
        const error=this.model.researchError(tech.id);
        this.researchDesc=tech.description;
        if(error)this.model.message=error;
        else{this.model.researchTechnology(tech.id);this.model.message=tech.name+' 已研发至 Lv'+(this.model.state.technologies?.[tech.id]??0)+'。';}
      });
      this.researchButtons.push({id:tech.id,label});
    });
    this.researchFeedback=this.text(this.researchPanel,'',0,-250,1120,70,25,C.parchment);
    this.button(this.researchPanel,'返回游戏',0,-315,360,()=>{this.researchPanel.active=false;});
    this.researchPanel.active=false;
  }
  private updateBgm():void {
    if(!this.bgm)return;
    const s=this.model.state;
    const want=s.phase==='battle'&&(s.round===16||s.round===32)?s.round:0;
    if(want===this.bgmRound)return;
    if(want&&this.bgmClips[want]){this.bgm.clip=this.bgmClips[want]!;this.bgm.loop=true;this.bgm.play();this.bgmRound=want;}
    else if(!want){this.bgm.stop();this.bgmRound=0;}
  }
  private cityPoint(col: number, row: number): { x: number; y: number } {
    const p = project(col, row);
    return { x: p.x, y: p.y + 30 };
  }
  private cityPoly(points: { x: number; y: number }[], color: string, stroke = ''): void {
    const g = this.cityArt;
    g.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) g.lineTo(points[i].x, points[i].y);
    g.close(); g.fillColor = new Color(color); g.fill();
    if (stroke) { g.strokeColor = new Color(stroke); g.lineWidth = 2; g.stroke(); }
  }
  private cityTile(col: number, row: number, fill: string, border = ''): void {
    this.cityPoly([this.cityPoint(col, row), this.cityPoint(col + 1, row), this.cityPoint(col + 1, row + 1), this.cityPoint(col, row + 1)], fill, border);
  }
  private drawCityFarm(cell: CityCell, ghost = false): void {

    const g = this.cityArt;
    const corners = [this.cityPoint(cell.col, cell.row), this.cityPoint(cell.col + 2, cell.row), this.cityPoint(cell.col + 2, cell.row + 2), this.cityPoint(cell.col, cell.row + 2)];
    this.cityPoly(corners, ghost ? '#8da55d' : '#80603e', ghost ? '#d4ed9b' : '#c5ab73');
    for (let i = 1; i < 8; i++) {
      const a = this.cityPoint(cell.col + i / 4, cell.row + 0.12), b = this.cityPoint(cell.col + i / 4, cell.row + 1.88);
      this.line(g, a.x, a.y, b.x, b.y, ghost ? '#b6d383' : '#b69b60', 3);
      for (let j = 1; j < 5; j++) {
        const p = this.cityPoint(cell.col + i / 4, cell.row + j * 0.36);
        this.line(g, p.x, p.y, p.x - 2, p.y + 7, '#cad875', 3);
      }
    }
    for (const p of corners) this.line(g, p.x, p.y, p.x, p.y + 14, '#cbb48a', 4);
  }
  private drawCityHall(): void {
    const g = this.cityArt, s = this.model.state;
    const p = this.cityPoint(0, 0), h = s.cityLevel ? 58 : 39;
    const local = (x: number, y: number) => ({ x: p.x + x, y: p.y + y });
    if (this.buildingArt?.has((['shelter','house','camp','settlement'] as BuildingKind[])[s.cityLevel])) {
      this.ellipse(g, p.x + 4, p.y - 4, 84, 29, '#587143');
      if (this.citySelection === 'hall' && !this.farmSelected) this.cityPoly([local(0, -44), local(88, 0), local(0, 44), local(-88, 0)], '#ffffff00', '#eed396');
      return;
    }
    this.ellipse(g, p.x + 6, p.y - 24, 97, 39, '#516d42');
    this.cityPoly([local(-80, 0), local(0, -40), local(0, h - 40), local(-80, h)], '#a68a60');
    this.cityPoly([local(0, -40), local(80, 0), local(80, h), local(0, h - 40)], s.cityLevel ? '#d0ba87' : '#bda16c');
    this.cityPoly([local(-88, h), local(0, h - 44), local(0, h + 54)], s.cityLevel ? '#745344' : '#b9975d');
    this.cityPoly([local(0, h - 44), local(88, h), local(0, h + 54)], s.cityLevel ? '#95694d' : '#ddbd76');
    this.cityPoly([local(-50, -15), local(-26, -27), local(-26, 8), local(-50, 20)], '#4e4230');
    this.cityPoly([local(29, -3), local(49, 7), local(49, 25), local(29, 15)], '#e7d09b');
    this.line(g, p.x, p.y + h + 54, p.x, p.y + h + 82, '#5d5137', 3);
    this.cityPoly([local(1, h + 81), local(30, h + 73 + Math.sin(s.elapsed * 3) * 3), local(1, h + 65)], C.gold);
    if (this.citySelection === 'hall' && !this.farmSelected) {
      this.cityPoly([local(0, -44), local(88, 0), local(0, 44), local(-88, 0)], '#ffffff00', '#eed396');
    }
  }
  private drawCity(): void {
    const g = this.cityArt; g.clear(); const s = this.model.state;
    // 所有地物采用同一投影，地图与建筑一体；界面栏独立于地图拖动。
    const terrain = ['#7f925b', '#82965e', '#7b8e56', '#84965f'];
    const radius=this.model.cityRadius;
    for (let col = -radius; col <= radius; col++) for (let row = -radius; row <= radius; row++) {
      const color = isRoad(col, row) ? '#b1a578' : terrain[((col * 11 + row * 7) % 4 + 4) % 4];
      this.cityTile(col, row, color, this.farmSelected ? '#a7b38a' : '');
    }
    const perimeter = [this.cityPoint(-radius,-radius),this.cityPoint(radius+1,-radius),this.cityPoint(radius+1,radius+1),this.cityPoint(-radius,radius+1)];
    for (let i = 0; i < 4; i++) this.line(g, perimeter[i].x, perimeter[i].y, perimeter[(i + 1) % 4].x, perimeter[(i + 1) % 4].y, '#aab47a', 3);
    for (let i = 0; i < 24; i++) {
      const side = i % 4, v = -4 + Math.floor(i / 4) * 1.7;
      const p = this.cityPoint(side < 2 ? (side ? 5.7 : -5.3) : v, side >= 2 ? (side === 2 ? -5.2 : 5.6) : v);
      this.ellipse(g, p.x, p.y - 4, 26, 12, '#4d673f');
      this.line(g, p.x, p.y, p.x, p.y + 31, '#70553d', 8);
      this.ellipse(g, p.x - 10, p.y + 30, 23, 21, '#426640');
      this.ellipse(g, p.x + 9, p.y + 44, 25, 30, '#4c7447');
    }
    this.drawCityHall();
    const plots=[...this.model.plots].sort((a,b)=>b.col+b.row-a.col-a.row);
    for(const plot of plots){
      const p=this.cityPoint(plot.col+1,plot.row+1);
      if(plot.kind==='farm')this.drawCityFarm(plot);
      else{
        this.cityPoly([this.cityPoint(plot.col,plot.row),this.cityPoint(plot.col+2,plot.row),this.cityPoint(plot.col+2,plot.row+2),this.cityPoint(plot.col,plot.row+2)],'#aa9671','#e0ce9f');
        const bodyColor:Record<string,string>={hospital:'#dbd6b7',archerCamp:'#526c83',militiaCamp:'#926e4a',tavern:'#b08954',researchTower:'#7a6aa8',trainingCamp:'#8a6a48',mageTower:'#5d6fb0'};
        const roofColor:Record<string,string>={hospital:'#518a76',archerCamp:'#466785',militiaCamp:'#9b6146',tavern:'#a04a3a',researchTower:'#55477d',trainingCamp:'#7a5230',mageTower:'#3d4a85'};
        this.rect(g,p.x-34,p.y,68,40,bodyColor[plot.kind]??'#926e4a',3);
        this.cityPoly([{x:p.x-44,y:p.y+35},{x:p.x,y:p.y+75},{x:p.x+44,y:p.y+35}],roofColor[plot.kind]??'#9b6146');
        if(plot.kind==='hospital'){this.line(g,p.x-12,p.y+22,p.x+12,p.y+22,'#326d63',6);this.line(g,p.x,p.y+10,p.x,p.y+34,'#326d63',6);}
        else if(plot.kind==='researchTower'||plot.kind==='mageTower'){this.line(g,p.x,p.y+8,p.x,p.y+52,'#e6ddff',4);this.ellipse(g,p.x,p.y+58,7,7,'#cdbcf5');}
        else if(plot.kind==='tavern'){this.rect(g,p.x-10,p.y+14,20,18,'#f0dfb6',2);}
        else this.line(g,p.x-8,p.y+18,p.x+15,p.y+48,'#eddaa3',4);
        if(plot.kind==='archerCamp'){g.strokeColor=new Color(C.gold);g.lineWidth=3;g.arc(p.x+8,p.y+32,16,-1.2,1.2,false);g.stroke();}
      }
      if(plot.id===this.selectedPlot)this.cityPoly([this.cityPoint(plot.col,plot.row),this.cityPoint(plot.col+2,plot.row),this.cityPoint(plot.col+2,plot.row+2),this.cityPoint(plot.col,plot.row+2)],'#ffffff00','#ffe4a2');
    }
    if(this.farmSelected){
      const invalid=!!this.model.placementError(this.farmCandidate);
      for(let col=this.farmCandidate.col;col<this.farmCandidate.col+2;col++)for(let row=this.farmCandidate.row;row<this.farmCandidate.row+2;row++)this.cityTile(col,row,invalid?'#b96d63':'#a4c47b',invalid?'#ffb6a4':'#e0f2a5');
      if(!invalid&&this.selectedBuild==='farm')this.drawCityFarm(this.farmCandidate,true);
    }
    if(this.buildingArt){
      const hall=this.cityPoint(0,0);this.buildingArt.show(this.cityHallImage,(['shelter','house','camp','settlement'] as BuildingKind[])[s.cityLevel],hall.x,hall.y,184,true);
      const farms=plots.filter(p=>p.kind==='farm');
      while(this.extraFarmImages.length<farms.length)this.extraFarmImages.push(BuildingArt.createNode(this.cityHallImage.parent!,'农田美术'+this.extraFarmImages.length));
      this.cityFarmImage.active=false;
      for(let i=0;i<this.extraFarmImages.length;i++){const p=farms[i],loc=p?this.cityPoint(p.col+1,p.row+1):{x:0,y:0};this.buildingArt.show(this.extraFarmImages[i],'farm',loc.x,loc.y,160,!!p);}
    }
  }


  private createSettings(): void {
    this.modal = this.node2D('设置与重开确认', this.safeUi, 0, 0, 1200, 480);
    this.modal.addComponent(BlockInputEvents);
    const g = this.modal.addComponent(Graphics); this.rect(g, -600, -240, 1200, 480, C.forest, 20);
    this.text(this.modal, '本地原型设置', 0, 170, 900, 60, 40);
    this.text(this.modal, '进度自动保存在当前设备/浏览器。关闭期间不产生离线收益。\n设置打开时战斗继续，清空重开会删除本地试玩进度。', 0, 45, 1060, 150, 32);
    this.button(this.modal, '保存并返回', -270, -135, 380, () => { this.modal.active = false; });
    this.button(this.modal, '确认清空并重开', 270, -135, 420, () => {
      this.catalog.active=false;this.roster.active=false;this.hospital.active=false;this.researchPanel.active=false;this.bgmRound=0;this.bgm?.stop();this.selectedPlot=0;this.model = new BattleModel(); this.cityOpen = false; this.modal.active = false; this.selected = 0;
    });
    this.modal.active = false;
  }
  private bindMapInput(input: Node, world: Node, camera: MapViewport, tap: (p: MapPoint) => void): void {
    const local = (event: EventTouch | EventMouse): MapPoint => {
      const p = event.getUILocation();
      return input.getComponent(UITransform)!.convertToNodeSpaceAR(new Vec3(p.x - 640, p.y - 360));
    };
    input.on(Node.EventType.TOUCH_START, (e: EventTouch) => {
      if (this.modal?.active || this.portrait?.active || this.catalog?.active || this.roster?.active || this.hospital?.active || this.researchPanel?.active) return;
      e.propagationStopped = true;
      camera.begin(e.getID() ?? 0, local(e));
    });
    input.on(Node.EventType.TOUCH_MOVE, (e: EventTouch) => {
      e.propagationStopped = true;
      camera.move(e.getID() ?? 0, local(e)); this.applyMapViews();
    });
    const end = (e: EventTouch, cancelled: boolean) => {
      e.propagationStopped = true;
      if (camera.end(e.getID() ?? 0, cancelled)) {
        const p = e.getUILocation();
        const point = world.getComponent(UITransform)!.convertToNodeSpaceAR(new Vec3(p.x - 640, p.y - 360));
        tap(point);
      } else { this.selected = 0; this.lastTap = 0; }
      this.applyMapViews();
    };
    input.on(Node.EventType.TOUCH_END, (e: EventTouch) => end(e, false));
    input.on(Node.EventType.TOUCH_CANCEL, (e: EventTouch) => end(e, true));
    input.on(Node.EventType.MOUSE_WHEEL, (e: EventMouse) => {
      if (this.modal?.active || this.portrait?.active || this.catalog?.active || this.roster?.active || this.hospital?.active || this.researchPanel?.active) return;
      e.propagationStopped = true;
      camera.zoomAt(local(e), Math.exp(Math.max(-0.25, Math.min(0.25, e.getScrollY() / 2400))));
      this.selected = 0; this.lastTap = 0; this.applyMapViews();
    });
  }
  private applyMapViews(): void {
    for (const [node, camera] of [[this.battleWorld, this.battleView], [this.cityWorld, this.cityView]] as const) {
      node.setPosition(camera.x, camera.y); node.setScale(camera.zoom, camera.zoom, 1);
    }
    this.battleReset.string = `归中 · ${Math.round(this.battleView.zoom * 100)}%`;
    this.cityTool.string = this.farmSelected ? '取消选址' : `归中 · ${Math.round(this.cityView.zoom * 100)}%`;
  }
  private tapBattlefield(local: MapPoint): void {
    if (this.cityOpen || this.modal.active || this.roster.active) return;
    const hitRadius = Math.max(22, 22 * screen.devicePixelRatio / view.getScaleX() / this.battleView.zoom);
    const enemy = this.model.enemies.map(u => ({ u, d: Math.hypot(u.x * 40 - local.x, u.y * 33 - local.y) })).filter(v => v.d < hitRadius).sort((a, b) => a.d - b.d)[0]?.u;
    if (!enemy) {
      this.selected = 0; this.lastTap = 0;
      if (Math.abs(local.x) < 90 && local.y > -50 && local.y < 145) { this.cityOpen = true; this.refresh(); }
      return;
    }
    const now = Date.now();
    if (this.selected === enemy.id && now - this.lastTap < 300) this.model.setFocus(enemy.id);
    else this.model.message = `${unitData(enemy.kind).name}：血量${Math.ceil(enemy.hp)}/${unitData(enemy.kind).hp}，攻击${unitData(enemy.kind).attack}；再次点按可集火。`;
    this.selected = enemy.id; this.lastTap = now; this.refresh();
  }
  private drawLandscape(): void {
    const g = this.art; g.clear();
    this.rect(g, -2400, -1400, 4800, 2800, '#6a8050', 0);
    this.ellipse(g, -240, -20, 550, 240, '#718954'); this.ellipse(g, 350, 20, 410, 210, '#7b9059');
    this.line(g, -620, -100, 630, 95, '#9b9d6c', 63);
    this.line(g, -620, -100, 630, 95, '#aaa879', 38);
    for (let i = 0; i < 150; i++) {
      const x = ((i * 193 + 31) % 1230) - 615, y = ((i * 127) % 420) - 190;
      if (Math.hypot(x, y) < 100) continue;
      this.line(g, x, y, x - 4, y + 7, i % 3 ? '#597746' : '#94a16a', 2);
      this.line(g, x, y, x + 6, y + 5, '#597746', 2);
    }
    for (const [x, y] of [[-560, 140], [-530, -140], [540, 145], [575, -150]]) {
      this.ellipse(g, x, y - 8, 37, 16, '#52683c');
      this.rect(g, x - 6, y - 5, 12, 45, '#6c5438', 3);
      this.ellipse(g, x - 14, y + 34, 28, 25, '#3b6340'); this.ellipse(g, x + 13, y + 40, 27, 32, '#456f44');
    }
  }
  private drawActors(): void {
    const g = this.units; g.clear(); const s = this.model.state;
    const building: BuildingKind = (['shelter','house','camp','settlement'] as BuildingKind[])[s.cityLevel];
    this.buildingArt?.show(this.battleHallImage, building, 0, 0, 150, !this.cityOpen);
    if (!this.buildingArt?.has(building)) {
      this.ellipse(g, 0, -24, 86, 41, '#53653e');
      this.rect(g, -62, -22, 124, 88, s.cityLevel ? '#b8a879' : '#91774d', 3);
      this.rect(g, -22, -22, 35, 49, '#3c392a', 2);
      g.fillColor = new Color(s.cityLevel ? '#694f40' : '#c0a868');
      g.moveTo(-78, 56); g.lineTo(0, 105); g.lineTo(78, 56); g.close(); g.fill();
      this.line(g, 0, 104, 0, 139, '#594d34', 4);
      const flutter = Math.sin(s.elapsed * 3) * 4;
      g.fillColor = new Color(C.gold); g.moveTo(2, 139); g.lineTo(34, 130 + flutter); g.lineTo(2, 119); g.close(); g.fill();
    }
    this.rect(g, -65, -42, 130, 10, C.ink, 3);
    this.rect(g, -63, -40, 126 * s.cityHp / this.model.maxCityHp, 6, '#a5cb72', 2);
    for (const u of [...s.units].sort((a, b) => b.y - a.y)) {
      const ally = unitData(u.kind).side === 'ally';
      const home = ally ? guardPost(u.post!) : { x: u.x, y: u.y };
      const returning = ally && !this.model.activeCombat && Math.hypot(u.x - home.x, u.y - home.y) > 0.01;
      const waiting = ally && !this.model.activeCombat && !returning;
      const idle = waiting ? Math.sin(s.elapsed * 2.6 + u.id * 1.4) * 1.5 : 0;
      const stride = returning ? Math.sin(s.elapsed * 12 + u.id) * 3 : 0;
      const x = u.x * 40, ground = u.y * 33, y = ground + idle;
      this.ellipse(g, x, ground - 9, 17, 8, '#4e6541');
      if (s.focus === u.id || this.selected === u.id) {
        g.strokeColor = new Color(s.focus === u.id ? '#ffdb73' : C.white); g.lineWidth = 3;
        g.ellipse(x, y - 4, 24, 14); g.stroke();
      }
      const bob = u.swing > 0 ? 4 : 0;
      const isHero=(HERO_KINDS as readonly string[]).includes(u.kind);
      const big=u.kind==='headlessKnight'||u.kind==='goblinBoss'||u.kind==='skeletonGeneral';
      if(u.kind==='headlessKnight'){g.strokeColor=new Color('#9a6ad0');g.lineWidth=3;g.ellipse(x,ground-4,200,165);g.stroke();}
      const sprited=!!this.unitArt?.has(u.kind as UnitVisualKey);
      if(sprited){
        let sn=this.unitSprites.get(u.id);
        if(!sn){sn=UnitArt.createNode(this.unitSpriteLayer,'单位美术'+u.id);this.unitSprites.set(u.id,sn);}
        sn.active=!this.cityOpen;
        this.unitArt.show(sn,u.kind as UnitVisualKey,x,ground-8,!ally,u.flash>0,u.swing>0?'attack':(returning||this.model.activeCombat)?'walk':'idle');
      } else {
        const sn=this.unitSprites.get(u.id); if(sn)sn.active=false;
      }
      if(isHero)this.rect(g,x-15,y-6,30,34,C.gold,6);
      if(!sprited){ this.line(g, x - 5, y, x - 8 + stride, ground - 7, '#352f29', 6); this.line(g, x + 4, y, x + 7 - stride, ground - 7, '#352f29', 6);
      const allyColor:Record<string,string>={archer:'#537d53',veteranArcher:'#3f6b4a',militia:'#9b744e',veteranMilitia:'#7d5a38',mage:'#6a5aa8',medic:'#b8c8a8',ron:'#8a4a3a',ailin:'#4a7a5a',frog:'#5a8a4a',guardCaptain:'#2f4f68'};
      this.rect(g, x - (big?16:11), y - 2, big?32:22, big?34:24, u.flash > 0 ? '#fff0bb' : ally ? (allyColor[u.kind]??'#3b6178') : unitData(u.kind).faction==='undead'?'#585464':'#67543b', 5);
      this.ellipse(g, x, y + 26, 12, 12, ally ? '#d4b48a' : unitData(u.kind).faction==='undead'?'#d6d5c0':'#a8bd65');
      if (ally && u.kind!=='archer') {
        this.rect(g, x - 13, y + 31, 26, 8, '#aeb7b1', 3);
        this.rect(g, x - 18, y + 1, 13, 21, '#b49658', 5);
      } else if(!ally && unitData(u.kind).faction==='goblin') {
        g.fillColor = new Color('#a8bd65'); g.moveTo(x - 10, y + 28); g.lineTo(x - 22, y + 35); g.lineTo(x - 12, y + 20); g.close(); g.fill();
      }
      this.line(g,x+12,y+6,x+18+bob,y+(u.kind==='militia'?48:29)+bob,'#d6d1ad',4);
      if(unitData(u.kind).range>1){g.strokeColor=new Color(C.gold);g.lineWidth=3;g.arc(x+18,y+17,15,-1.4,1.4,false);g.stroke();if(u.swing>0){const target=s.units.find(t=>t.id===u.target);if(target)this.line(g,x+20,y+20,target.x*40,target.y*33+20,unitData(u.kind).type==='magic'?'#b898ed':'#e2d3a5',2);}}
      if(u.kind==='goblinBoss'){this.rect(g,x-12,y+33,24,10,C.gold,1);} }
      if(unitData(u.kind).job==='盾卫')this.rect(g,x-22,y,14,30,'#927e56',3);
      if(unitData(u.kind).job==='辅助')this.line(g,x-5,y+12,x+5,y+12,'#b5e3a3',4);
      this.rect(g, x - 18, y + 45, 36, 6, C.ink, 2);
      this.rect(g, x - 17, y + 46, 34 * u.hp / UNIT_DATA[u.kind].hp, 4, ally ? '#a6d58b' : '#e69c72', 1);
      if((u.shield??0)>0)this.rect(g,x-17,y+52,34*Math.min(1,(u.shield??0)/50),3,'#e8f2ff',1);
      if(u.fearedUntil&&s.elapsed<u.fearedUntil)this.ellipse(g,x,y+58,5,5,'#b07ad8');
      if (u.swing > 0) this.line(g, x + 15, y + 16, x + 30, y + 28, '#ffe9a4', 4);
    }
    const aliveIds=new Set(s.units.map(u=>u.id));
    for(const [id,sn] of this.unitSprites) if(!aliveIds.has(id)) sn.active=false;
    this.unitSpriteLayer.active=!this.cityOpen;
  }
  private refresh(): void {
    const s = this.model.state;
    const status = { ready: '整备', battle: '交战', victory: '已守住', defeat: '城池失守', complete: '阶段1完成' }[s.phase];
    const value = `城池 ${Math.ceil(s.cityHp)}/${this.model.maxCityHp}     铜币 ${s.coins}     ${this.model.research.towerBuilt?'研究点 '+this.model.research.points:'研究未解锁'}     第 ${s.round}/${PLAYABLE_ROUNDS} 回合 · ${status}     驻军 ${this.model.guards.length}/${this.model.armyCapacity}`;
    if (value !== this.lastHud) { this.hud.string = value; this.lastHud = value; }
    this.hud.node.active=!this.hospital.active&&!this.roster.active&&!this.researchPanel.active;
    this.cityFeedback.node.active=!this.hospital.active;
    this.hint.string = this.storageFailed ? '当前无法保存，请勿依赖重开恢复。' : this.model.message;
    this.artStatus.string = this.buildingArt?.settled ? (this.buildingArt.hasFailures ? '部分建筑加载失败 · 暂用占位图' : '建筑美术已加载') : '建筑美术加载中';
    this.roundButton.string = s.phase === 'battle' ? `交战中 · 敌人${this.model.enemies.length}` : s.phase === 'defeat' ? '免费回到战前' : s.phase === 'complete' ? '32回合已完成' : s.round === 0 ? '开始首战' : '迎敌 · 下一回合';
    this.cityPanel.active = this.cityOpen;
    this.art.node.active = !this.cityOpen; this.units.node.active = !this.cityOpen;
    this.battlefield.active = !this.cityOpen; this.battleTitle.active = !this.cityOpen;
    this.battleBar.active = !this.cityOpen; this.hint.node.active = !this.cityOpen;
    const plot=this.model.plots.find(p=>p.id===this.selectedPlot);
    const income=plot?.kind==='farm'?FARM_LEVELS[plot.level-1]:null;
    const plotDesc=(kind:PlotKind):string=>kind==='hospital'?'战后付费治疗存活部队':kind==='researchTower'?`研究点 ${this.model.research.points} · 每30秒+1，迎敌+5`:kind==='tavern'?'招募/复活英雄':kind==='trainingCamp'?'训练士兵进阶（需科技）':kind==='mageTower'?'招募魔法师 · 70铜':kind==='militiaCamp'?'招募民兵 · 8铜':'招募弓箭手 · 10铜';
    this.cityInfo.string=this.farmSelected?`${PLOT_NAMES[this.selectedBuild]} · 占地2×2\n位置 ${this.farmCandidate.col},${this.farmCandidate.row}\n${this.model.placementError(this.farmCandidate)||'可建，等待确认'}`:plot?`${PLOT_NAMES[plot.kind]} · ${plot.level}级\n${income?`每10秒＋${income.passive}铜，迎敌另＋${income.round}铜`:plotDesc(plot.kind)}\n位置 ${plot.col},${plot.row}`:`${this.model.townName}\n耐久 ${Math.ceil(s.cityHp)}/${this.model.maxCityHp} · 驻军 ${this.model.guards.length}/${this.model.armyCapacity}\n农田 ${this.model.plots.filter(p=>p.kind==='farm').length}/${this.model.farmCapacity}`;
    this.upgradeLabel.string=s.cityLevel>=3?'定居点已建成':s.cityLevel===2?'升级定居点 · 900铜':s.cityLevel===0?'升级房屋 · 30铜':'升级营地 · 180铜';
    this.farmChoice.string='建造目录';
    this.buildLabel.string=this.farmSelected?`确认建设 · ${this.model.buildingCost(this.selectedBuild)}铜`:plot?.kind==='farm'?(plot.level>=3?'农田已达三级':plot.level===2?'农田升级 · 120铜':'农田升级 · 30铜'):plot?(plot.kind==='hospital'?'进入医院':plot.kind==='researchTower'?'打开研究':plot.kind==='tavern'?'英雄招募':plot.kind==='trainingCamp'?'训练士兵':plot.kind==='mageTower'?'招募魔法师 · 70铜':plot.kind==='militiaCamp'?'招募民兵 · 8铜':'招募弓手 · 10铜'):`修缮城池 · ${this.model.repairCost}铜`;
    for(let i=0;i<this.hospitalPatients.length;i++){const u=this.model.guards[i];this.hospitalPatients[i].string=u?`${unitData(u.kind).name} ${Math.ceil(u.hp)}/${unitData(u.kind).hp}\n${this.model.treatmentCost(u.id)?'治疗 · '+this.model.treatmentCost(u.id)+'铜':'健康'}`:'空余驻军位';}
    this.hospitalAll.string='全队治疗 · '+this.model.treatmentCost()+'铜';
    this.hospitalTitle.string='医院 · 铜币 '+s.coins+' · 点士兵或全队治疗';
    this.catalogFeedback.string=this.model.message;
    for(const b of this.catalogButtons){
      const built=b.kind!=='farm'&&this.model.plots.some(p=>p.kind===b.kind);
      const err=this.model.buildingError(b.kind);
      b.label.string=`${PLOT_NAMES[b.kind]} · ${this.model.buildingCost(b.kind)}铜${built?' · 已建':err?' · 未解锁':''}`;
    }
    this.hospitalFeedback.string=this.model.activeCombat?'城外正在交战，暂时无法治疗。':this.model.message+'\n每20点缺失生命收1铜，全队合并取整。';
    this.rosterFeedback.string=this.model.message;
    for(let i=0;i<this.rosterButtons.length;i++){const u=this.model.guards[i];this.rosterButtons[i].string=u?`${this.rosterSelected===u.id?'选中：':''}${unitData(u.kind).name}\n血量 ${Math.ceil(u.hp)}/${unitData(u.kind).hp}`:i>=this.model.armyCapacity?'驻军位尚未开放':'空余驻军位';}
    for(const b of this.recruitButtons){
      const data=unitData(b.kind as never);
      const rerr=this.model.recruitError(b.kind as never); b.label.string=`${data.name} · ${data.cost}铜${rerr?(rerr.includes('驻军已满')?' · 驻军已满':rerr.includes('铜币')?' · 铜币不足':' · 未解锁'):''}`;
    }
    for(const b of this.heroButtons){
      const h=this.model.heroes[b.kind];
      b.label.string=this.model.guards.some(u=>u.kind===b.kind)?`${unitData(b.kind).name} · 在阵`:h.unlocked?`${unitData(b.kind).name} · 复活 ${this.model.heroCost(b.kind)}铜`:`${unitData(b.kind).name} · 招募 ${this.model.heroCost(b.kind)}铜`;
    }
    const selectedUnit=this.model.guards.find(u=>u.id===this.rosterSelected);
    this.trainButton.string=selectedUnit?`训练${unitData(selectedUnit.kind).name} · ${TRAINING_COST}铜`:`训练选中 · ${TRAINING_COST}铜`;
    this.researchTitle.string=`科技研究 · 研究点 ${this.model.research.points} · 铜币 ${s.coins}${this.model.research.towerBuilt?'':' · 未建研究塔'}`;
    for(const b of this.researchButtons){
      const tech=TECHNOLOGIES.find(x=>x.id===b.id)!;
      const lv=s.technologies?.[tech.id]??0;
      const err=this.model.researchError(tech.id);
      b.label.string=`${tech.name} Lv${lv}/${tech.maxLevel} · ${tech.pointCost}点${tech.coinCost?'+'+tech.coinCost+'铜':''}${lv>=tech.maxLevel?' · 满级':err?' · 未解锁':''}`;
    }
    this.researchFeedback.string=this.model.message+(this.researchDesc?'\n'+this.researchDesc:'');
    this.updateBgm();
    this.applyMapViews();
    this.cityFeedback.string = s.phase === 'battle' ? `城外正在交战！耐久 ${Math.ceil(s.cityHp)}/${this.model.maxCityHp}，可随时返回。` : this.storageFailed ? '当前无法保存，请勿依赖重开恢复。' : this.model.message;
    if (s.phase === 'defeat') this.cityFeedback.string = '城池已失守！返回战场可免费回到战前。';
    if (this.cityOpen) this.drawCity();
  }
  private persist(): void {
    try { sys.localStorage.setItem(SAVE_KEY, JSON.stringify(this.model.save())); this.storageFailed = false; }
    catch { this.storageFailed = true; }
  }
  update(dt: number): void {
    const frame = screen.windowSize; const rotated = frame.height > frame.width;
    const safe = sys.getSafeAreaRect();
    const left = Math.max(0, safe.x), bottom = Math.max(0, safe.y);
    const right = Math.min(1280, safe.x + safe.width), top = Math.min(720, safe.y + safe.height);
    const uiScale = Math.min(1, Math.max(0.1, right - left) / 1280, Math.max(0.1, top - bottom) / 720);
    this.safeUi.setScale(uiScale, uiScale, 1);
    this.safeUi.setPosition((left + right) / 2 - 640, (bottom + top) / 2 - 360);
    this.portrait.active = rotated;
    if (rotated) { this.cityView.cancel(); this.battleView.cancel(); }
    if (this.hidden) return;
    if (!rotated) {
      this.accumulator += Math.min(dt, 0.25);
      while (this.accumulator >= 1 / 30) { this.model.tick(1 / 30); this.accumulator -= 1 / 30; }
    } else if (this.model.state.phase !== 'defeat') {
      // 旋转提示只暂停交战；在线产业仍累计，避免偷偷推进战斗。
      this.model.tickProduction(Math.min(dt, 0.25));
    }
    this.saveClock += dt;
    if (this.saveClock >= 0.5) { this.refresh(); this.saveClock = 0; this.persist(); }
    this.drawActors();
    if (this.cityOpen) this.drawCity();
  }
}
