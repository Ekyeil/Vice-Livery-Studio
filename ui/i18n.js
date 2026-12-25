export const T = {
zh: {
 all:'全部', mod:'已修改', search:'搜索车辆、涂装或品牌…', settings:'目录与语言', outlines:'显示轮廓', v3d:'3D', vflat:'平面图',
 images:'涂装', patterns:'可调色图案', unnamed:'未命名涂装', unnamedP:'未命名图案', unknownCar:'其他图片', unknownVeh:'未知车辆',
 noCar:'没有匹配的车辆，请换个关键词。', noMod:'还没有修改过车辆。选一辆车，导出涂装，编辑后再替换。', noLiv:'这辆车没有符合条件的涂装。',
 orig:'原始图片', yours:'已安装你的图片', other:'已由其他模组替换', extract:'导出为 PNG', extractOrig:'导出原图', replace:'用我的图片替换…', restore:'恢复原图',
 used1:'使用此图片的菜单项', also:'也会影响以下车辆', more:'另有 {n} 辆', paint:'预览车漆颜色', paintNote:'此处仅用于预览，实际车漆颜色可在游戏中选择。',
 patNote:'图案 PNG 的蓝色通道记录区域编号，红色和绿色通道记录形状。上传自己的画作时，请替换“涂装”中的图片。图案替换尚未在游戏内验证。',
 edition:'游戏版本', allEditions:'全部版本', standard:'标准版', ultimate:'仅终极版', unknown:'未知',
 workshops:'改装店开放范围', unknownShop:'未知改装店', shopHelp:'请按游戏中的实际情况设置。常规改装店默认推定为标准版可用，独眼威利改装店的神秘喷漆（41 号）仅限终极版。特殊涂装（40 号）和未识别的店铺默认未知。选择标准版并开启筛选后，会隐藏仅限终极版的涂装。',
 ultimateOnly:'仅终极版', unreachable:'标准版无法选用此涂装。可在下方选择同车型的可用槽位，转移当前图片后再安装。', unknownEdition:'尚未确认适用版本，请在“目录与语言”中核对改装店编号。',
 movePreview:'在目标槽位预览当前图片', moveInstalled:'转移已安装的图片并预览', limitedPalette:'可调色图案仅支持约 {n} 种基础颜色，转换会损失色彩和细节。请先检查预览。', equip:'已安装。重启游戏后，请选择“{name}”。',
 err_palette:'该图案没有可用的颜色，请选择其他槽位。', err_target:'预览槽位已变化，请重新选择图片。', err_edition:'标准版无法使用该槽位，请选择其他目标。',
 destination:'复制到标准版涂装槽位', previewOn:'导出原图并在目标槽位预览', redirected:'将“{from}”复制到“{to}”。安装后，请在游戏中选择“{to}”。', alreadyModified:'该槽位已有替换图片。',
 sharedWarning:'其他菜单项也会使用这些纹理：{keys}。', noDestination:'这辆车没有兼容的标准版槽位。请检查改装店设置。',
 only:'隐藏不可用涂装', tag0:'未出售', tag1:'待解锁', offer2:'游戏内可购买', offer1:'需在游戏内解锁', offer0:'游戏内未出售',
 offerNote2:'有改装店从一开始就出售这款涂装。如果找不到，可以换一种类型的改装店。', offerNote1:'游戏文件显示，满足特定条件后才能在改装店购买。', offerNote0:'游戏文件中存在这款涂装，但没有改装店出售。你仍可能在路上的车辆上看到它。',
 shop:'可能出售的改装店：{s}。', shops:{2:'豪华车',3:'低底盘车',6:'越野车',7:'赛车',10:'跑车与性能改装',11:'综合改装',12:'摩托车',13:'摩托车',14:'摩托车',16:'船艇',40:'特殊涂装',41:'独眼威利改装店 · 神秘喷漆'},
 zones:'图案颜色', zonesNote:'调整初始颜色仅影响预览。其余区域显示下方选择的车漆颜色。', reset:'重置', share:'占图像面积的 {n}%', twins:'以下图案与它共用文件，替换时也会受影响', pending:'正在预览，尚未安装', install:'安装到游戏', cancel:'取消', hold:'按住查看原图',
 live:'在编辑器中再次保存文件，预览会自动更新。', resized:'图片尺寸为 {w} × {h}，将缩放至 {W} × {H}。', ratio:'图片尺寸为 {w} × {h}，宽高比与原图不同。拉伸至 {W} × {H} 后可能变形。',
 clear:'透明区域将显示车漆。', clearNo:'这款涂装没有车漆蒙版，透明区域将被填充。', extracted:'已保存：{f}', open:'在文件夹中显示', installed:'已安装，重启游戏后生效。', restored:'已恢复原图，重启游戏后生效。',
 hint3d:'拖动旋转 · 滚轮缩放', hintFlat:'拖动平移 · 滚轮缩放 · 双击适应窗口', loadingCar:'正在加载车辆…', noModel:'这辆车没有可用的 3D 模型，仍可查看平面图。', dropHere:'将图片拖放到这里', dropSub:'先预览，再决定是否安装',
 setTitle:'目录与语言', fGame:'GTA VI 目录', fVodka:'VODKA 目录', fOut:'图片导出目录', change:'更改…', notset:'未找到', language:'语言', rebuild:'重新读取游戏文件', close:'关闭',
 boot0:'正在查找 GTA VI 和 VODKA…', bootFirst:'首次启动需要读取游戏文件并建立目录，约需十秒。每个游戏版本只需建立一次。', s1:'读取涂装和文本', s2:'匹配名称', s3:'查找 3D 模型', s4:'建立涂装目录',
 needGame:'未找到 GTA VI。请选择包含 game_scarlett_master.exe 的文件夹。', needVodka:'未找到 VODKA。仍可浏览和导出涂装，安装需要 VODKA。', pickGame:'选择 GTA VI 目录', pickVodka:'选择 VODKA 目录', skip:'暂时跳过 VODKA',
 err_game:'所选目录中缺少 GTA VI 的 game_scarlett_master.exe。', err_vodka:'所选目录中缺少 VODKA 纹理插件 plugins\\vise-textures.asi。', err_place:'游戏位于磁盘根目录，读取工具无法在该磁盘上写入。请将游戏移到子目录，例如 C:\\Games\\GTA6。', err_tool:'程序旁缺少 tools\\openrage-cli.exe 或 gta6_names。请重新完整解压下载包。', err_image:'无法读取图片。请使用 PNG、JPG、WebP、BMP 或 TGA。', err_locked:'文件正被占用，请关闭游戏后重试。', noVodka:'请选择 VODKA 目录以安装涂装。',
 up:'向上', front:'车头', mirrored:'镜像', imgs:'图片', retry:'重试', originalSuffix:'原图',
 p:{bonnet:'引擎盖',boot:'后备厢',bumper_f:'前保险杠',bumper_r:'后保险杠',door_l:'左车门',door_r:'右车门',door_lr:'左后车门',door_rr:'右后车门',roof:'车顶',top:'顶部',left:'左侧',right:'右侧',frontp:'车头',rear:'车尾',under:'底部'}
},
en: { all:'All', mod:'Modified', search:'Car, livery, brand…', settings:'Folders and language', outlines:'Outlines', v3d:'3D', vflat:'Flat image',
 images:'Liveries', patterns:'Recolourable designs', unnamed:'Unnamed livery', unnamedP:'Unnamed design', unknownCar:'Other images', unknownVeh:'Unknown vehicle',
 noCar:'No car matches. Try another word.', noMod:'Nothing is modified yet. Pick a car, extract its livery, paint it, then replace it.', noLiv:'This car has none of these.',
 orig:'Original image', yours:'Your image is installed', other:'Replaced by another mod', extract:'Extract as PNG', extractOrig:'Extract the original', replace:'Replace with my image…', restore:'Put the original back',
 used1:'Menu entries that use this image', also:'Also changes on:', more:'and {n} more', paint:'Car paint in the preview', paintNote:'Only for this preview. In the game, the player picks it.',
 patNote:'The PNG of a design is not a picture: blue holds zone numbers, red and green hold shapes. To put your own art on the car, replace a livery instead. Replacing a design has not been tried in the game yet.',
 edition:'Game edition', allEditions:'All editions', standard:'Standard', ultimate:'Ultimate only', unknown:'Unknown',
 workshops:'Workshop access', unknownShop:'Unknown workshop', shopHelp:'Set each workshop to match your game. Regular shops start as Standard estimates. One-Eyed Willie’s Mystery Paint Job (#41) requires Ultimate. Special and unidentified shops start as unknown. Standard mode hides Ultimate-only offers when filtering.',
 ultimateOnly:'Ultimate only', unreachable:'Standard cannot equip this livery. Move your image to another slot below before installing.', unknownEdition:'Edition access is unknown. Check the workshop number under Settings.',
 movePreview:'Preview current image on target', moveInstalled:'Preview installed image on target', limitedPalette:'Design conversion uses about {n} base colours. Check the preview for lost colours and detail.', equip:'Installed. Restart the game and equip {name}.',
 err_palette:'This design has no usable colours. Choose another slot.', err_target:'The target changed. Select your image again.', err_edition:'This slot requires Ultimate. Choose a Standard slot.',
 destination:'Copy to a Standard slot', previewOn:'Extract original and preview', redirected:'Copying {from} to {to}. Equip {to} in the game.', alreadyModified:'This slot already has a replacement.',
 sharedWarning:'Other entries also use these textures: {keys}.', noDestination:'No compatible Standard slot found on this vehicle. Check workshop access in Settings.',
 only:'Hide unavailable liveries', tag0:'Not in shops', tag1:'To unlock', offer2:'Offered in the game', offer1:'To unlock in the game', offer0:'Not offered in the game',
 offerNote2:'A workshop sells it from the start. Not every workshop has everything: try another kind if you do not see it.', offerNote1:'A workshop can sell it, but the game files tie it to a condition you must meet first.', offerNote0:'It is in the game files, but no workshop sells it. It may still appear on cars in the world.',
 shop:'Likely workshop: {s}.', shops:{2:'luxury',3:'lowrider',6:'off-road',7:'racing',10:'sport and tuning',11:'general',12:'motorbikes',13:'motorbikes',14:'motorbikes',16:'boats',40:'special liveries',41:'One-Eyed Willie’s Auto Shop · Mystery Paint Job'},
 zones:'Colours of the design', zonesNote:'These are its starting colours. Change them here to try ideas: it only affects this preview. The rest is the car’s paint, at the bottom of this panel.', reset:'Reset', share:'{n} % of the sheet', twins:'Same file, other colours or zones. Replacing it changes these too:', pending:'Preview, not installed yet', install:'Install in the game', cancel:'Cancel', hold:'Hold to see the original',
 live:'Save the file again in your editor and this preview updates by itself.', resized:'Your image is {w} × {h}. It will be resized to {W} × {H}.', ratio:'Your image is {w} × {h}, which is not the right shape. It will be stretched to {W} × {H} and may look distorted.',
 clear:'Transparent areas will show the car’s paint.', clearNo:'This livery has no paint mask: transparent areas will be filled.', extracted:'Saved: {f}', open:'Show in folder', installed:'Installed. Restart the game to see it.', restored:'Original restored. Restart the game to see it.',
 hint3d:'Drag to turn · scroll to zoom', hintFlat:'Drag to move · scroll to zoom · double-click to fit', loadingCar:'Loading the car…', noModel:'No 3D model for this vehicle. The flat image still works.', dropHere:'Drop your image here', dropSub:'It opens as a preview first', 
 setTitle:'Folders and language', fGame:'GTA VI folder', fVodka:'VODKA folder', fOut:'Extracted images', change:'Change…', notset:'Not found', language:'Language', rebuild:'Read the game again', close:'Close',
 boot0:'Looking for GTA VI and VODKA…', bootFirst:'First start: reading your game to build the catalogue. This takes about ten seconds and happens once per game version.', s1:'Reading liveries and texts', s2:'Matching names', s3:'Finding the 3D models', s4:'Building the catalogue',
 needGame:'GTA VI was not found. Choose the folder that holds game_scarlett_master.exe.', needVodka:'VODKA was not found. You can browse and extract without it, but not install.', pickGame:'Choose the GTA VI folder', pickVodka:'Choose the VODKA folder', skip:'Continue without VODKA',
 err_game:'This folder does not hold GTA VI (game_scarlett_master.exe is missing).', err_vodka:'This folder does not hold VODKA with its texture plugin (plugins\\vise-textures.asi is missing).', err_place:'The game sits directly at the root of a drive, and the reading tool then refuses to write on that drive. Move the game into a subfolder, for example C:\\Games\\GTA6.', err_tool:'tools\\openrage-cli.exe is missing next to Livery Studio. Unzip the whole download again.', err_image:'This file could not be read as an image. Use PNG, JPG, WebP, BMP or TGA.', err_locked:'A file is in use. Close the game, then try again.', noVodka:'Choose the VODKA folder to install liveries.',
 originalSuffix:'original', up:'UP', front:'FRONT', mirrored:'mirrored', imgs:'Images', retry:'Try again',
 p:{bonnet:'Hood',boot:'Trunk',bumper_f:'Front bumper',bumper_r:'Rear bumper',door_l:'Left door',door_r:'Right door',door_lr:'Rear left door',door_rr:'Rear right door',roof:'Roof',top:'Top',left:'Left side',right:'Right side',frontp:'Front',rear:'Rear',under:'Underside'} },
fr: { all:'Toutes', mod:'Modifiées', search:'Voiture, livrée, marque…', settings:'Dossiers et langue', outlines:'Contours', v3d:'3D', vflat:'Image à plat',
 images:'Livrées', patterns:'Motifs recolorables', unnamed:'Livrée sans nom', unnamedP:'Motif sans nom', unknownCar:'Autres images', unknownVeh:'Véhicule inconnu',
 noCar:'Aucune voiture trouvée. Essaie un autre mot.', noMod:'Rien n’est modifié pour l’instant. Choisis une voiture, extrais sa livrée, peins-la, puis remplace-la.', noLiv:'Cette voiture n’en a pas.',
 orig:'Image d’origine', yours:'Ton image est installée', other:'Remplacée par un autre mod', extract:'Extraire en PNG', extractOrig:'Extraire l’original', replace:'Remplacer par mon image…', restore:'Remettre l’original',
 used1:'Noms du menu qui utilisent cette image', also:'Change aussi sur :', more:'et {n} autres', paint:'Peinture de la voiture (aperçu)', paintNote:'Seulement pour l’aperçu. En jeu, c’est le joueur qui la choisit.',
 patNote:'Le PNG d’un motif n’est pas un dessin : le bleu contient des numéros de zones, le rouge et le vert des formes. Pour mettre ton propre dessin sur la voiture, remplace plutôt une livrée. Le remplacement d’un motif n’a pas encore été essayé en jeu.',
 edition:'Édition du jeu', allEditions:'Toutes les éditions', standard:'Standard', ultimate:'Ultime uniquement', unknown:'Inconnu',
 workshops:'Accès aux ateliers', unknownShop:'Atelier inconnu', shopHelp:'Ajuste chaque atelier selon ton jeu. Les ateliers ordinaires sont présumés Standard. La peinture mystère de One-Eyed Willie (#41) exige l’édition Ultime. Confirme les autres ateliers selon leur numéro. Le filtre Standard masque les offres réservées à l’édition Ultime.',
 ultimateOnly:'Éd. Ultime', unreachable:'Selon tes réglages, cette livrée est inaccessible en édition Standard. Choisis un autre emplacement ci-dessous.', unknownEdition:'Édition inconnue. Vérifie le numéro de l’atelier dans les réglages.',
 movePreview:'Prévisualiser l’image actuelle sur la cible', moveInstalled:'Prévisualiser l’image installée sur la cible', limitedPalette:'Le motif utilise environ {n} couleurs de base. Vérifie les couleurs et les détails dans l’aperçu.', equip:'Installation terminée. Redémarre le jeu et choisis {name}.',
 err_palette:'Ce motif ne contient aucune couleur utilisable. Choisis un autre emplacement.', err_target:'La cible a changé. Sélectionne à nouveau ton image.', err_edition:'Cet emplacement exige l’édition Ultime. Choisis un emplacement Standard.',
 destination:'Copier vers un emplacement Standard', previewOn:'Extraire l’original et prévisualiser', redirected:'Copie de {from} vers {to}. Choisis {to} dans le jeu.', alreadyModified:'Cet emplacement est déjà modifié.',
 sharedWarning:'D’autres entrées utilisent ces textures : {keys}.', noDestination:'Aucun emplacement Standard compatible sur ce véhicule. Vérifie les ateliers dans les réglages.',
 only:'Masquer les livrées indisponibles', tag0:'Pas en vente', tag1:'À débloquer', offer2:'Proposé en jeu', offer1:'À débloquer en jeu', offer0:'Pas proposé en jeu',
 offerNote2:'Un atelier le vend dès le début. Les ateliers n’ont pas tous la même chose : essaie un autre type si tu ne le vois pas.', offerNote1:'Un atelier peut le vendre, mais les fichiers du jeu le lient à une condition à remplir d’abord.', offerNote0:'Il est dans les fichiers du jeu, mais aucun atelier ne le vend. Il peut quand même apparaître sur des voitures en ville.',
 shop:'Atelier probable : {s}.', shops:{2:'luxe',3:'lowrider',6:'tout-terrain',7:'course',10:'sport et tuning',11:'généraliste',12:'motos',13:'motos',14:'motos',16:'bateaux',40:'livrées spéciales',41:'One-Eyed Willie’s Auto Shop · peinture mystère'},
 zones:'Couleurs du motif', zonesNote:'Ce sont ses couleurs de départ. Change-les ici pour essayer : ça ne touche que l’aperçu. Le reste est la peinture de la voiture, en bas de ce panneau.', reset:'Réinitialiser', share:'{n} % de la feuille', twins:'Même fichier, autres couleurs ou zones. Le remplacer change aussi :', pending:'Aperçu, pas encore installé', install:'Installer dans le jeu', cancel:'Annuler', hold:'Maintenir pour voir l’original',
 live:'Enregistre à nouveau le fichier dans ton logiciel de dessin : l’aperçu se met à jour tout seul.', resized:'Ton image fait {w} × {h}. Elle sera redimensionnée en {W} × {H}.', ratio:'Ton image fait {w} × {h}, ce n’est pas le bon format. Elle sera étirée en {W} × {H} et risque d’être déformée.',
 clear:'Les zones transparentes montreront la peinture de la voiture.', clearNo:'Cette livrée n’a pas de masque de peinture : les zones transparentes seront remplies.', extracted:'Enregistré : {f}', open:'Voir le fichier', installed:'Installée. Redémarre le jeu pour la voir.', restored:'Original remis. Redémarre le jeu pour le voir.',
 hint3d:'Glisser pour tourner · molette pour zoomer', hintFlat:'Glisser pour déplacer · molette pour zoomer · double-clic pour tout voir', loadingCar:'Chargement de la voiture…', noModel:'Pas de modèle 3D pour ce véhicule. L’image à plat fonctionne quand même.', dropHere:'Dépose ton image ici', dropSub:'Elle s’ouvre d’abord en aperçu',
 setTitle:'Dossiers et langue', fGame:'Dossier de GTA VI', fVodka:'Dossier de VODKA', fOut:'Images extraites', change:'Changer…', notset:'Introuvable', language:'Langue', rebuild:'Relire le jeu', close:'Fermer',
 boot0:'Recherche de GTA VI et de VODKA…', bootFirst:'Premier lancement : lecture de ton jeu pour construire le catalogue. Ça prend une dizaine de secondes, une seule fois par version du jeu.', s1:'Lecture des livrées et des textes', s2:'Association des noms', s3:'Recherche des modèles 3D', s4:'Construction du catalogue',
 needGame:'GTA VI est introuvable. Choisis le dossier qui contient game_scarlett_master.exe.', needVodka:'VODKA est introuvable. Tu peux parcourir et extraire sans lui, mais pas installer.', pickGame:'Choisir le dossier de GTA VI', pickVodka:'Choisir le dossier de VODKA', skip:'Continuer sans VODKA',
 err_game:'Ce dossier ne contient pas GTA VI (game_scarlett_master.exe est absent).', err_vodka:'Ce dossier ne contient pas VODKA avec son module de textures (plugins\\vise-textures.asi est absent).', err_place:'Le jeu est posé directement à la racine d’un disque, et l’outil de lecture refuse alors d’écrire sur ce disque. Déplace le jeu dans un sous-dossier, par exemple C:\\Jeux\\GTA6.', err_tool:'tools\\openrage-cli.exe est absent à côté de Livery Studio. Décompresse à nouveau tout le téléchargement.', err_image:'Ce fichier n’a pas pu être lu comme une image. Utilise PNG, JPG, WebP, BMP ou TGA.', err_locked:'Un fichier est utilisé. Ferme le jeu, puis réessaie.', noVodka:'Choisis le dossier de VODKA pour installer des livrées.',
 originalSuffix:'original', up:'HAUT', front:'AVANT', mirrored:'en miroir', imgs:'Images', retry:'Réessayer',
 p:{bonnet:'Capot',boot:'Coffre',bumper_f:'Pare-chocs avant',bumper_r:'Pare-chocs arrière',door_l:'Porte gauche',door_r:'Porte droite',door_lr:'Porte arrière gauche',door_rr:'Porte arrière droite',roof:'Toit',top:'Dessus',left:'Côté gauche',right:'Côté droit',frontp:'Avant',rear:'Arrière',under:'Dessous'} } };

export function language(saved, locale) {
  if (Object.hasOwn(T, saved)) return saved;
  const base = locale.toLowerCase().split(/[-_]/)[0];
  return Object.hasOwn(T, base) ? base : 'en';
}

export function displayName(name, lang) {
  return name?.[lang]?.trim() || name?.en?.trim() || name?.fr?.trim() || '';
}

export function chineseError(message) {
  if (/^image:|no image|nothing extracted/.test(message)) return T.zh.err_image;
  if (/^openrage-cli|^texts:|^catalogue:|no livery was found/.test(message)) return '无法读取涂装目录，请检查游戏版本和 OpenRage 工具。';
  if (/^mods folder:|VODKA folder/.test(message)) return '无法写入模组目录，请检查 VODKA 路径和写入权限。';
  if (/^export|^png:/.test(message)) return '无法保存图片，请检查导出目录和可用空间。';
  if (/^settings:/.test(message)) return '无法保存设置，请检查程序目录的写入权限。';
  if (/shares its storage/.test(message)) return '此纹理与其他纹理共用存储空间，无法单独替换。';
  if (/cannot be written|unsupported texture/.test(message)) return '暂不支持此纹理格式。';
  if (/replacement|dgtex/.test(message)) return '无法读取替换纹理，请检查模组文件。';
  if (/texture|pack|ttpf|compression/.test(message)) return '无法读取纹理，请检查游戏文件是否完整。';
  return '操作失败，请检查文件和目录设置后重试。';
}
