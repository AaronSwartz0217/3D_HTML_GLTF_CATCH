from grab3d.detect import make_candidate, sniff_extension, suffix_from_url


def test_suffix_ignores_query_string():
    assert suffix_from_url("https://cdn.example/a/model.glb?token=x") == ".glb"


def test_sniffs_glb_magic():
    assert sniff_extension(b"glTF" + bytes(100), "https://x/a", "octet/stream") == ".glb"


def test_sniffs_gltf_json():
    body = b'{"asset":{"version":"2.0"},"scenes":[]}'
    assert sniff_extension(body, "https://x/api", "application/json") == ".gltf"


def test_rejects_tiny_candidate():
    assert make_candidate("https://x/model.glb", "model/gltf-binary", b"glTF", 10) is None


def test_real_glb_scores_above_generic_bin():
    glb = make_candidate("https://x/model.glb", "", b"glTF" + bytes(2000), 100)
    binary = make_candidate("https://x/data.bin", "", bytes(3000), 100)
    assert glb and binary and glb.score > binary.score

