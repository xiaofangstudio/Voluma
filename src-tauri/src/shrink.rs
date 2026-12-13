use flate2::write::ZlibEncoder;
use flate2::Compression;
use lopdf::{Document, Object};
use std::io::Write;

/// lopdf 在保存时会把已经解开过的流（典型是 PDF 里的图片）原样写回，
/// 却没有把 /Filter 带上，于是 60 KB 的 PNG 变成 7 MB 的裸 RGB。
/// 保存前把「没带 Filter 的大流」重新用 Flate 压一遍。
pub fn compress_plain_streams(doc: &mut Document) {
    let ids: Vec<_> = doc
        .objects
        .iter()
        .filter_map(|(id, object)| match object {
            Object::Stream(stream) => {
                let has_filter = stream.dict.get(b"Filter").is_ok();
                if !has_filter && stream.content.len() > 32 * 1024 {
                    Some(*id)
                } else {
                    None
                }
            }
            _ => None,
        })
        .collect();
    for id in ids {
        let Ok(Object::Stream(stream)) = doc.get_object_mut(id) else {
            continue;
        };
        let mut encoder = ZlibEncoder::new(Vec::new(), Compression::default());
        if encoder.write_all(&stream.content).is_err() {
            continue;
        }
        let Ok(packed) = encoder.finish() else {
            continue;
        };
        if packed.len() + 64 < stream.content.len() {
            stream.dict.set("Filter", Object::Name(b"FlateDecode".to_vec()));
            stream.content = packed;
        }
    }
}
