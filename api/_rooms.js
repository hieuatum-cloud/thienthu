// Phòng chuyển tiếp trong bộ nhớ: nhận gói tin (đã mã hóa) từ một người và gửi cho người còn lại.
const rooms = (globalThis.__thienThuRooms ??= new Map());

export function join(room, ws) {
  if (!/^[a-z0-9]{8,64}$/i.test(room)) return ws.close(1008, 'bad room');
  let set = rooms.get(room);
  if (!set) rooms.set(room, (set = new Set()));
  if (set.size >= 6) return ws.close(1013, 'full');
  set.add(ws);
  ws.on('message', (data, binary) => {
    for (const o of set) if (o !== ws && o.readyState === 1 && o.bufferedAmount < 1 << 20) o.send(data, { binary });
  });
  const leave = () => {
    set.delete(ws);
    if (!set.size) rooms.delete(room);
  };
  ws.on('close', leave);
  ws.on('error', leave);
}
