# python scripts/comfy-workflows.py → comfyui/example_workflows/*.json
# The example workflows: every outlet of a FrameSeeker node wired to a preview and nothing after it, so whoever
# opens one connects the outlets they want to their own model. Generated rather than hand-edited so the two stay
# alike and the link ids stay consistent.
import json, os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUTS = [("shot", "FRAMESEEKER_SHOT"), ("preview", "IMAGE"), ("depth", "IMAGE"), ("lineart", "IMAGE"), ("pose", "IMAGE"), ("hint", "IMAGE"),
        ("people_mask", "MASK"), ("focus_mask", "MASK"), ("pose_keypoint", "POSE_KEYPOINT"), ("info", "STRING"), ("export_dir", "STRING"),
        ("width", "INT"), ("height", "INT")]

def build(first_type, first_title, first_widgets, first_inputs, note):
    nodes, links = [], []
    nid, lid = [0], [0]
    def node(type_, pos, size, widgets=None, inputs=None, outputs=None, title=None, props=None):
        nid[0] += 1
        n = {"id": nid[0], "type": type_, "pos": pos, "size": size, "flags": {}, "order": nid[0] - 1, "mode": 0,
             "inputs": inputs or [], "outputs": outputs or [], "properties": {"Node name for S&R": type_, **(props or {})}}
        if widgets is not None: n["widgets_values"] = widgets
        if title: n["title"] = title
        nodes.append(n); return n
    def link(a, slot, b, bslot, type_):
        lid[0] += 1
        links.append([lid[0], a["id"], slot, b["id"], bslot, type_])
        a["outputs"][slot]["links"].append(lid[0]); b["inputs"][bslot]["link"] = lid[0]
    src = node(first_type, [40, 80], [420, 520], first_widgets, first_inputs,
               [{"name": n, "type": t, "links": [], "slot_index": i} for i, (n, t) in enumerate(OUTS)], title=first_title)
    y = 40
    for slot, (name, t) in enumerate(OUTS):
        if t == "IMAGE":
            p = node("PreviewImage", [560 + (slot - 1) * 330, 40], [320, 380], None, [{"name": "images", "type": "IMAGE", "link": None}], title=name)
            link(src, slot, p, 0, "IMAGE")
    for k, slot in enumerate([6, 7]):
        m = node("MaskToImage", [560 + k * 560, 470], [220, 30], None, [{"name": "mask", "type": "MASK", "link": None}], [{"name": "IMAGE", "type": "IMAGE", "links": [], "slot_index": 0}])
        p = node("PreviewImage", [800 + k * 560, 470], [320, 300], None, [{"name": "images", "type": "IMAGE", "link": None}], title=OUTS[slot][0])
        link(src, slot, m, 0, "MASK"); link(m, 0, p, 0, "IMAGE")
    reg = node("FrameSeekerRegions", [40, 700], [320, 100], ["kind:environment"], [{"name": "shot", "type": "FRAMESEEKER_SHOT", "link": None}],
               [{"name": "mask", "type": "MASK", "links": [], "slot_index": 0}, {"name": "words", "type": "STRING", "links": [], "slot_index": 1}, {"name": "ids", "type": "STRING", "links": [], "slot_index": 2}])
    link(src, 0, reg, 0, "FRAMESEEKER_SHOT")
    m = node("MaskToImage", [400, 700], [220, 30], None, [{"name": "mask", "type": "MASK", "link": None}], [{"name": "IMAGE", "type": "IMAGE", "links": [], "slot_index": 0}])
    p = node("PreviewImage", [660, 700], [300, 300], None, [{"name": "images", "type": "IMAGE", "link": None}], title="regions: mask")
    link(reg, 0, m, 0, "MASK"); link(m, 0, p, 0, "IMAGE")
    w = node("PreviewAny", [40, 840], [560, 160], [], [{"name": "source", "type": "*", "link": None}], title="regions: words")
    link(reg, 1, w, 0, "STRING")
    info = node("PreviewAny", [1700, 470], [500, 460], [], [{"name": "source", "type": "*", "link": None}], title="info")
    link(src, 9, info, 0, "STRING")
    nodes.append({"id": nid[0] + 1, "type": "Note", "pos": [40, -200], "size": [900, 180], "flags": {}, "order": nid[0], "mode": 0,
                  "inputs": [], "outputs": [], "properties": {}, "widgets_values": [note]})
    nid[0] += 1
    return {"last_node_id": nid[0], "last_link_id": lid[0], "nodes": nodes, "links": links, "groups": [], "config": {}, "extra": {}, "version": 0.4}

scene = open(os.path.join(ROOT, "scenes", "classroom-talk.json"), encoding="utf-8").read()
NOTE = ("FrameSeeker plans the shot; drawing it is up to you. Every outlet of the FrameSeeker node is wired to a preview here and to "
        "nothing else: connect the ones you want to your own model (depth / lineart / pose to ControlNets, the masks and region words to "
        "regional prompts or inpainting, preview to img2img, pose_keypoint to a pose editor). FrameSeeker Regions picks people or things by id, "
        "focus, people, all or kind:<kind>.")
shot = build("FrameSeekerShot", "FrameSeeker Shot",
             [scene, 1, "fixed", 3, 1, 1, 1, "", 4000], [],
             NOTE + "\n\nThis one starts from a scene JSON (runs offline). Paste a story instead to have it extracted by an LLM, configured in "
             "ComfyUI's environment: FRAMESEEKER_LLM_URL, FRAMESEEKER_LLM_KEY, FRAMESEEKER_LLM_MODEL. The first run downloads the frameseeker "
             "binary for this computer from the GitHub release (or set FRAMESEEKER_BIN).")
load = build("FrameSeekerLoadExport", "Load FrameSeeker Export", ["", 1, 1], [],
             NOTE + "\n\nThis one reads an export folder (the one with frameseeker.json) made by the frameseeker binary, `npm run frameseeker`, "
             "or a FrameSeeker Shot node: nothing else to install.")
for name, wf in (("frameseeker-shot.json", shot), ("frameseeker-load-export.json", load)):
    with open(os.path.join(ROOT, "comfyui", "example_workflows", name), "w", encoding="utf-8", newline="\n") as f:
        json.dump(wf, f, indent=1, ensure_ascii=False); f.write("\n")
    print(name, len(wf["nodes"]), "nodes", len(wf["links"]), "links")
