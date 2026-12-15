// North has no floor area (Malhar M, 15 Dec 2026): its 12L is all racks (10L racks + 2L HD racks). The 8L floor capacity set in Controls
// made North read 56 % — cleared, so all North stock counts against 12L.
export const sql = /* sql */ `
update sop_wh_capacity_settings set special_capacity = null where warehouse = 'North';
update sop_wh_capacity set special_capacity = null where warehouse = 'North';
`;
