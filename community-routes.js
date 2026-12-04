// Public API deliberately has no write path accepting raw tracks, identities, or timestamps.
export function createCommunityRoutesApi(callRpc) {
  const unavailable = error => {
    if (!['PGRST202','42883'].includes(error?.code)) throw error;
    const missing = new Error('Las rutas comunitarias todavía no están habilitadas.');
    missing.code = 'COMMUNITY_ROUTES_UNAVAILABLE';
    throw missing;
  };
  async function rpc(name,params={}) {
    try { return await callRpc(name,params); } catch (error) { return unavailable(error); }
  }
  function runParams(runId) {
    if (typeof runId!=='string' || runId.length<1 || runId.length>180) throw new Error('Carrera no válida.');
    return {p_run_id:runId};
  }
  function cleanPoint(point) {
    const {lat,lon} = point ?? {};
    if (!Number.isFinite(lat) || Math.abs(lat)>90 || !Number.isFinite(lon) || Math.abs(lon)>180) return null;
    return {lat,lon};
  }
  function cleanRoute(row,id) {
    if (!Number.isInteger(row?.distance_m) || row.distance_m<300
      || row.distance_m>31000 || !Array.isArray(row.points) || row.points.length<3 || row.points.length>2400) return null;
    const points = row.points.map(cleanPoint);
    if (points.some(point=>!point)) return null;
    return {
      id, title:'Ruta de la comunidad',
      start:'Ruta compartida y recortada por privacidad · no verificada en terreno',
      points, length:row.distance_m, minutes:Math.ceil(row.distance_m*.007), community:true,
    };
  }
  return {
    async list(bounds) {
      const {south=-90,west=-180,north=90,east=180} = bounds ?? {};
      const rows = await rpc('raztro_public_community_routes',{p_south:south,p_west:west,p_north:north,p_east:east});
      return (Array.isArray(rows) ? rows : []).flatMap(row=>{
        const route = typeof row?.id==='string' && cleanRoute(row,'community:'+row.id);
        return route ? [route] : [];
      });
    },
    async preview(runId) {
      const rows = await rpc('raztro_preview_community_route',runParams(runId));
      const route = cleanRoute(rows?.[0],'community-preview:'+runId);
      if (!route) throw new Error('No se pudo preparar la vista previa de esta carrera.');
      return route;
    },
    async mine() {
      const rows = await rpc('raztro_my_community_routes');
      return (Array.isArray(rows) ? rows : []).flatMap(row=>typeof row?.id==='string' && typeof row.run_id==='string'
        ? [{id:'community:'+row.id,runId:row.run_id}] : []);
    },
    async publish(runId) { return 'community:' + await rpc('raztro_publish_community_route',runParams(runId)); },
    async retract(runId) { return await rpc('raztro_retract_community_route',runParams(runId)); },
  };
}
