# FrameSeeker: planning the camera from a story, with composition rules measured on films

*Technical report, FrameSeeker 0.3.0, December 2026. How to use the software is in the [README](../README.md); how the
code is organised, in [DEVELOPING.md](DEVELOPING.md). [中文版](RESEARCH_CH.md) · [日本語版](RESEARCH_JP.md).*

## Abstract

Image models draw well but cannot be told where the camera stands, nor what a picture is for. FrameSeeker separates
that decision from the drawing. Given a story and a number of pictures, a language model writes the set, the cast and
a storyboard: for each picture, one instant on the set and what the picture must make the viewer understand (her
face, what he sees, how small she is against the bus, the injured ankle). Everything after that is deterministic
code: a gray-box 3D stage, a search over thousands of cameras for the best by one score, built from composition rules
taken from the film and photography literature and measured against films, each picture's intent turned into
preferences by the devices films use for it, and structure maps (depth, line art, OpenPose, a mask per person and
thing) that carry the chosen shot to any image renderer. Measured on reference shots rebuilt from ten anime episodes,
each scored once with the scorer frozen beforehand, the director's own camera ranks in the top 5% of the search's
random valid cameras in **87 of 149 shots (58%)**, against 13% for the published composition score of Liu et al.
(2010), 7% for the rule of thirds and 5% by chance; the current version, on four episodes of series it had never
seen, reaches 38 of 60 (63%).

**Contents:** [1 Introduction](#1-introduction) · [2 Related work](#2-related-work) · [3 Method](#3-method) ·
[4 Evaluation](#4-evaluation) · [5 Rendering](#5-rendering) · [6 Limitations and open questions](#6-limitations-and-open-questions) ·
[References](#references) · [Appendix A: gallery](#appendix-a-gallery) · [Appendix B: the pose library](#appendix-b-the-pose-library)

---

## 1. Introduction

A striking frame is mostly composition: how far the camera is, how high, from which side, at what tilt, with which
lens, and what frames the subject. A sequence is a series of such choices, each serving one thing the story needs. An
image model given a prompt makes all of these choices implicitly and cannot be held to any of them. They are
geometry, so FrameSeeker solves them as geometry, and leaves the drawing to an existing renderer.

![left: the camera FrameSeeker chose, on a gray-box stage; right: an image model drawing that shot from its structure maps](rendered/classroom-talk-1.jpg)

*Figure 1. Left: the camera FrameSeeker chose, on the gray-box stage it built from the scene. Right: an image model
(SDXL + ControlNet) drawing that shot from the structure maps. The camera, the people's places, the back in the
foreground and the desk all carry over.*

The project rests on three decisions.

1. **No AI judge.** The camera is the best by one score, a formula (§3.2) whose every term is a published rule or a
   frequency measured on films. Nobody's personal taste is a standard, the author's included; where a rule from the
   literature was not supported by the data, it was removed.
2. **Composition and intent are separate layers.** Whether a frame is well made and what the frame is for are
   different questions; the second decides which devices the first should reward (§3.3).
3. **The output is a decision, not a picture.** What leaves FrameSeeker is a camera and maps that any renderer able
   to follow depth and pose can use (§5).

### 1.1 From a story to a strip

A three-sentence story (the input was in Chinese; translated here), four pictures:

> On the way home from school, Xiaoyao runs across the crossing after the bus, slips and falls flat on the pavement.
> She grits her teeth and tries to get up, but her right ankle shoots with pain, so swollen her shoe barely fits.
> Aliang crouches down, looks at her foot and sighs: "Stop pushing it. I'll carry you."

![the sprain strip: four gray-box panels, each panel's subject in red](gallery/sprain-strip.png)

*Figure 2. The strip. Each panel's subject is red.*

| Panel | The instant (the LLM's beat) | What it must convey (the LLM's intent) | What the camera search found | Score |
|---|---|---|---|---|
| 1 | she slips chasing the bus | `scale(her, against: bus)` | from above the street (4.2 m, 35 mm): the bus big, the two of them small | 0.879 |
| 2 | she tries to get up, in pain | `face(her)`, `vulnerable(her)` | a high angle (32° down) on her bowed head | 0.852 |
| 3 | the swollen ankle | `detail(her, right_foot)` | an insert: the camera 27 cm off the ground, on the ankle | 0.968 |
| 4 | he crouches: "I'll carry you" | `together(him, her)`, `face(him)` | from near the ground (39 cm), looking up at him past her shoulder, on the side of the two of them where his face shows | 0.717 |

The language model chose the ankle insert itself. The storyboard is saved
([`storyboards/sprain.json`](../storyboards/sprain.json)); given back, it replays the strip with no language model,
deterministically.

<details>
<summary><b>A second strip: a farewell, and what the camera check changed</b></summary>

> After class, two people are left in the classroom. … "I'm transferring tomorrow." Ken stuffs the last book into his
> bag … Xue sits at her desk, head down, her fingers gripping the hem of her skirt, saying nothing. Ken walks to the
> classroom door and stops. He doesn't look back; with his back to her he raises his right hand, thumb up: "Don't cry,
> class rep." Then he slides the door open and walks out.

![the farewell strip](gallery/farewell-strip.png)

| Panel | Intent | Score | |
|---|---|---|---|
| 1 | `together(Ken, Xue)` | 0.889 | over her shoulder: he says it lightly, she sits across the room |
| 2 | `detail(Xue, hands)` | 0.987 | the hands gripping the skirt: an insert the LLM chose itself |
| 3 | `sees(Xue → Ken)` | 0.885 | the same side of the line: Ken at the door, thumb up, and Xue across the room in one frame |
| 4 | `alone(Xue)` | 0.910 | she sits alone in the emptied room |

The language model's first storyboard paired a face with something no single camera could also serve:
`together(Ken, Xue)` with `face(Ken)` while they sat 3 m apart (0.306), and `alone(Xue)` with `face(Xue)` (0.374). The
camera check (§3.1) found both conflicts and sent them back with the numbers; the second answer is the one above. The
model also marked Xue as withdrawn in every panel, so where she is the subject her back gets the share directors give
it (§3.3). [`storyboards/farewell.json`](../storyboards/farewell.json).
</details>

---

## 2. Related work

**Composition of a photograph.** Liu, Chen, Wolf and Cohen-Or (2010) score a photograph's arrangement on its picture
plane (rule of thirds, diagonal dominance, visual balance, region size) and optimise crops and retargeting with it.
FrameSeeker uses their score as one term and as a baseline (§4); its finding is that the picture plane alone does not
tell a director's camera from others.

**Shot scale in films.** Cutting (2015) measured the frequencies of shot scales over 13 956 frames from 48 films;
FrameSeeker's shot-scale term follows those frequencies.

**Film grammar.** Mascelli (1965), Arijon (1976) and Katz (1991) describe the devices: the close-up for reaction,
camera angles for power and weakness, the two-shot, the external reverse, the insert and cut-in, the 180° and 30°
rules. They are the sources of the intent layer's devices (§3.3) and of the continuity rules between panels.

**Automatic cinematography.** Bares, Thainimit and McDermott (2000) cast camera placement as constraint satisfaction
over visibility and occlusion. Jhala and Young (2005) treat a shot as a communicative act, planned on three levels:
geometric composition, camera parameters for affect, coherence across shots. Lai, Wu, Sanokho, Christie and Li (2014)
go from communicative goals (build emotion, isolation, affinity) through techniques to shot specifications, looked up
in shots annotated from films. Bian et al. (2026, *Look-Before-Move*) turn a directorial intent into an observation
contract (subjects, relations, what must be visible) before a Monte Carlo viewpoint search. FrameSeeker's search is
of the same kind as the last; its contribution is the scorer measured against films (§3.2, §4), the intent layer
written by a language model from a story and checked against the scene, and the hand-off to image renderers.

**Camera control and film directing.** Christie, Olivier and Normand (2008) survey camera control from constraint
solving to optimisation. Ronfard (2021) divides a virtual director's work into the choice of shots (*découpage*),
staging people and camera for each (*mise-en-scène*) and the shots' order and length (*montage*), and finds that few
systems cover all three and that staging the people together with the camera is rare. In those terms FrameSeeker's
storyboard model does the découpage and places the people, its search does the camera's half of the mise-en-scène,
and its montage is two continuity rules (§6.3). Lino and Christie (2015) parametrise the cameras that hold two
people at given places in the frame (the Toric space), which a random search does not exploit (§6.2). Galvane,
Ronfard, Lino and Christie (2015) choose the cameras of a whole sequence by dynamic programming over shot quality,
continuity and rhythm; FrameSeeker chooses panel by panel, except for the side of the line (§3.1). Jiang et al. (2020) learn camera behaviour from film clips
and apply it to new animation; FrameSeeker's priors are a small, measured description of the same kind.

---

## 3. Method

### 3.1 Pipeline

```mermaid
flowchart LR
  T([story text]) --> P1
  subgraph scene["scene — phases 1–3"]
    P1["1 · extract<br/>LLM: the set and the cast,<br/>faithful to the text"] --> P2["2 · staging<br/>LLM may only add set pieces"]
    P2 --> P3["3 · realize<br/>solver + set dressing,<br/>one panel's beat at a time"]
  end
  subgraph intent["intent"]
    SB["storyboard<br/>LLM: N panels, each a beat<br/>and what it must convey"] --> DEV["devices<br/>intent → preferences"]
  end
  subgraph camera["camera — phases 4–5"]
    P4["4 · camera search<br/>composition rules"] --> P5["5 · structure maps"]
  end
  subgraph generate["generate — phase 6"]
    P6["6 · render<br/>(a replaceable adapter)"]
  end
  T --> SB
  P1 -- "set and cast" --> SB
  SB -- "beats" --> P3
  P3 -- "3D world" --> P4
  DEV -. "preferences" .-> P4
  P5 -- "shot + maps" --> P6
  P6 --> I([pictures])
  P4 -. "rate(world): a set piece stays<br/>only if the strip's shots improve" .-> P2
```

| Phase | Input → output | Who decides |
|---|---|---|
| 1. Extract | story → **scene JSON**: the place, the people (pose, placement, look), structures, effects, the moment | a language model, told to add nothing the text does not say; the solver checks its answer |
| Storyboard | story + scene → N **panels**: each a beat (who is present, where, pose, expression) and an intent | a language model; each beat must solve on the set, each intent is checked against its beat, then tried with the camera |
| 2. Staging | scene → scene with set pieces added | a language model proposes; an addition is kept only if the strip's score rises (and drops when it is taken out) |
| 3. Realize | scene + beat → **gray-box 3D world**: mannequins in poses, boxes, cylinders, glass, beams, the place's dressing | code: a relation solver, then set dressing by the kind of place |
| 4. Camera search | world + preferences → the best *k* **shots** that differ | code: thousands of random cameras, hard constraints, composition terms, the intent's devices, local refinement |
| 5. Structure maps | world + camera → depth, line art, OpenPose, a mask per person / effect / structure / part of the set, each person's planned joints | code: one ray pass |
| 6. Render | scene + shot + maps → picture | a renderer (§5) |

Everything from phase 3 on is deterministic. Phases 1–5 are the project's own work; phase 6 hands the maps to an
existing renderer.

**Why several panels.** One camera cannot say everything a moment holds: a director cuts between a low angle on one
person and a high angle on the other. So the set and the cast are written once, and each panel is one **beat** on
that set with its own **intent**, at most two things to convey, searched on its own.

**The camera check.** Before anything is drawn, the camera tries every panel. Two things no single camera can serve
together (a face read up close and the same person small and alone), a thing no camera can show at that instant, or
the same instant drawn twice go back to the language model with the numbers.

**Continuity.** The panels are cut together. While the same two people face each other, the camera keeps to one side
of the line between them (the 180° rule): the side on which those panels together score best, not the one the first
of them happens to take (in the strip of §1.1 the first panel gives up 0.07 so that the last can show his face:
0.59 → 0.72). Two panels in a row about the same person differ by at least 30° or a shot
size, so the cut does not jump (the 30° rule). An insert neither follows nor sets either rule.

### 3.2 The camera score

Every camera FrameSeeker chooses is the best one by a single score, and the evaluation (§4) tests that score alone.
For a camera $c$ (position, target, roll, focal length, aspect) on the stage built for a panel:

```math
c^{*}=\arg\max_{c}\,S(c),\qquad
S(c)=\underbrace{\prod_{g}g(c)}_{\text{continuity}}\;\cdot\;
\Big(\,C(c)\cdot\prod_{j}p_j(c)^{\,u_j}\Big)^{\frac{1}{1+\sum_j u_j}}
```

```math
C(c)=\big[\,c\ \text{passes the hard constraints}\,\big]\cdot\prod_{i}t_i(c)^{\,w_{\tau i}/\sum_k w_{\tau k}}
```

- $C(c)$, the **composition score**: a weighted geometric mean of the terms $t_i(c)\in[0,1]$ below, with weights
  $w_{\tau i}$ set by the scene's rough shot type $\tau$ (scale, action, emotion, reveal). It is zero for a camera
  that breaks a hard constraint: the subject or the payoff not visible, the action line running into the lens, a
  camera inside a wall or outside the room, the subject too small.
- $p_j(c)$, $u_j$: the **intent's preferences** and their weights (§3.3), each a device films use for what the panel
  must convey, folded in against the composition score at weight 1. With no intent, $S=C$.
- $g(c)$: **continuity gates** between panels (the 180° and 30° rules), 1 when kept and near 0 when broken.
- Every factor is floored at 0.02 before the mean, so a broken rule has a fixed cost and such shots still differ. A
  term at the floor multiplies $C$ by $0.02^{w/\sum w}$: 0.90 for the lightest term of an emotion shot, 0.55 for
  its heaviest. Only a hard constraint or a gate removes a camera outright.

A geometric mean, not a sum: five easy terms cannot hide one rule broken badly, and a camera that ignores what the
panel is for cannot win on composition alone. The search draws thousands of random valid cameras around the subject,
scores them, and refines the best locally.

The score ranks the cameras of one panel; its value does not compare across panels. Each thing a panel must convey
takes weight from the rest (composition has 40% of the exponent with one, 29% with two), so a panel with more to say
is judged less on composition and its best camera scores lower.

| Term $t_i$ | What it rewards | From |
|---|---|---|
| composition | the picture plane: rule of thirds for subjects and lines, diagonal dominance, visual balance, region size, on the regions and lines the scene projects to | Liu et al. 2010, with the paper's constants |
| subject_size | the person's size in frame, by how often films use each shot scale (action shots blended with the action references; an insert by the part's size) | Cutting 2015; reference shots |
| scale, sky | for something big: a low camera looking up, the thing tall in frame, open sky | the scale shot |
| framing | near things at the frame's edges, nothing near across the middle | Mateu-Mestre, *Framed Ink* |
| foreshortening | the action line at least 50° from the view, so it reads as a line | |
| overlap | the subject not covered by nearer people or glass | Bares et al. 2000 |
| merger | nothing thin growing out of the head | photographic practice (mergers) |
| aspect | portrait for a tall payoff, landscape for a crossing | |
| face, tilt, roll, height, lead_room | the **camera priors**: how often directors choose each value, against how often a random camera has it | measured on films, below |

**Camera priors** are one rule for every quantity the search varies. A random camera already favours some
configurations (most random cameras see a person's front or profile, few look straight down), so each quantity $x_q$
is binned, and in each bin $k$ the reference shots of §4 ($f_k$) and the search's own valid random cameras on the
same rebuilt scenes ($r_k$, scaled to as many as there are shots: $\hat r_k$) are counted:

```math
t_q(c)=\frac{b_{k(x_q(c))}}{\max_m b_m},\qquad b_k=\sqrt{\frac{f_k+\frac12}{\hat r_k+\frac12}}
```

piecewise linear between the bins' centres. The ratio says how much more often directors choose that value than
chance; the square root is because these quantities are correlated with other terms. Where a second quantity
changes the picture (lead room, by how far across the frame the face points), each of its strata has its own
counts. The counts are measured by one script (`npm run priors`), not written by hand; on 160 reference shots from
eleven episodes:

| Quantity | What directors do, against random cameras |
|---|---|
| **camera height** (scale shots and inserts left out) | 82 of 145 shots at 1–1.4 m, where random cameras would put 18; under 0.6 m, 3 against 14; over 4 m, 2 against 52. Films keep the camera near a standing person's chest-to-eye height and change the angle from there |
| **tilt** | looking slightly up (5–20°) is the most common against chance; looking down over 45°, 3 of 160 against 22 |
| **roll** | 158 of 160 shots level (under 3°), where random cameras would put 138; the other two at about 20°. A rolled horizon is a choice films rarely make |
| **face angle** | the front most, three quarters from behind least (3 against 35), a back in between (16 against 34) |
| **lead room** (a head off centre: which side the space is on) | the space ahead of the face in 25 of 31 such shots when the face is near profile and 58 of 89 otherwise; random cameras put it on either side equally |

Two rules keep the priors honest. **Every quantity the search varies is judged**, by a measured prior or a stated
reason (a test checks this against the sampler): the roll had no prior until this was made a rule, and a third of the
search's shots came out a few degrees off level, which films almost never are. The focal length has no prior because
it cannot be measured on these references (none could be recovered from vanishing points); its effects are judged
through foreshortening and subject size. **A prior's bins stay within what the sampler reaches**, and the local
refinement stays there too: a bin no random camera falls in has no ratio.

In statistical terms $b_k^2$ is a binned estimate of the density ratio between directors' cameras and the
sampler's, the quantity noise-contrastive estimation fits with the sampler as its noise (Gutmann and Hyvärinen
2012). Multiplying the quantities' ratios treats them as independent; the square root is a flat discount for their
not being so. The priors therefore belong to this sampler, and they are part of what the evaluation's ranking
measures; §4.3 separates them from the rest.

**A prior describes convention, not quality.** What directors usually do mixes what works with what is cheap or
possible to make (Bordwell 1997 reads film style as practitioners' solutions to practical problems). For anime,
Tomino (2024) writes that he kept backgrounds slightly low partly because they are quicker to draw (a classroom
without forty desks in view), that some character designs cannot be drawn from below or above, and that a line
spoken with the back to the camera has its own mark in a storyboard, where limited animation cannot act speech with
three mouth drawings. The priors reproduce such habits without telling their reasons apart.

Rare choices are therefore rare in the search's shots as in films. Reaching for one on purpose (a low angle, a back,
a tilted horizon) is the intent layer's job (§3.3), as a preference that outweighs the prior.

**Rules the data did not support are removed.** "Never crop the subject at a joint" (Katz 1991) was a term until the
reference shots showed, within each shot scale, a joint at the frame's edge as often as random cameras put one there.

**Weights.** The terms' weights depend on the scene's rough shot type (scale, action, emotion, reveal), the first,
coarse form of intent. Fitting the weights to the reference shots (a conditional logit, leave one episode out) did
not beat the hand-set ones, which were kept.

### 3.3 Composition and intent

Two questions are kept apart:

- **Composition**: is the frame well made? How the things in it are arranged, against photographic practice. This is
  what the camera scorer (§3.2) measures, against what directors do.
- **Cinematographic intent**: what is the shot for? What must the viewer notice, understand, feel?

Every device a film has (viewpoint, frontality, a high or low angle, an insert, lighting, a vanishing point) serves
an intent. Without the intent stated, each new feature is a patch for a symptom. Back shots scored low; a gaze feature
was built to explain them and found no clean signal, because a back shot is right when the shot is about what the
person sees and wrong when it is about their face. The automatic-cinematography literature makes the same split
(§2). FrameSeeker therefore has three layers:

```
story ──► INTENT ──────────► DEVICES ─────────────► COMPOSITION ──► camera
          what the viewer     how films convey it     is the frame
          must understand     (low angle for power,   well made?
          (face, sees,        point of view for       (the scorer)
          power, detail, …)   what someone sees, …)
```

**The vocabulary.** An intent is what the storyboard model writes for each panel: a subject (where the eye goes
first), at most two things to convey, most important first, and who at that instant grieves, holds back what they
feel or walks away (*withdrawn*). Each kind of thing to convey is written once in code, with its arguments and what it
means; the model is shown that list, and its answer is read against it: a kind that does not exist, an id the scene
does not have or a body part the mannequin lacks rejects the answer.

**What an intent changes.** Three things, and only these; the composition scorer itself is unchanged.

*What must be in frame.* The subject becomes the search's focus, and everything a thing to convey names (the person,
what they look at, the bus) a hard constraint. The scene's action line and payoff stay hard constraints only when the
intent names them: a reaction shot need not show the tower the beam melts.

*A preference per thing to convey*, the $p_j$ of §3.2. Films have one or more devices for each kind, and the
preference is met as well as the best of them:

```math
p_j(c)=\max_{d\,\in\,D(k_j)} d\big(V(c)\big),\qquad u_j=\kappa_{k_j}\cdot\begin{cases}1.5 & j=1\\ 1 & j>1\end{cases}
```

where $V(c)$ is what camera $c$ shows, measured (each person's share in frame and seen, size, face angle, the
camera's height against their eyes, what they look at), $D(k)$ the devices of kind $k$, and $\kappa_k = 1$ for every
kind: a first choice, not measured.

*A detail* (`detail(who, part)`) makes the shot an insert: the cameras are drawn near the part, and the part's size
replaces the person's shot scale in the score.

A withdrawn subject also changes one prior: the back's bin of the face-angle table is raised by the share directors
give such a person: 29% of their shots against 15% in everyday talk (§4.5). It stays a minority choice.

| Kind | Device $d(V)$: each factor a linear ramp, 0 at the first value, 1 at the second | Source |
|---|---|---|
| `face(who)` | head seen × face turned from the lens 75° → 30° × size long shot → medium shot (0.9 → 2.1 person heights per frame) | Mascelli: the close-up for reaction |
| `sees(who, target)` | best of: over the shoulder or a two-shot, head seen × target seen 10% → 50%; point of view, camera 1.5 m → 0.6 m from them × target seen 10% → 50% | Mascelli; Arijon: the external reverse |
| `power(who)` | head seen × camera 0.1 m above → 0.5 m below their eyes × tilt 2° down → 8° up | Mascelli; Jhala & Young 2005 |
| `vulnerable(who)` | head seen × camera 0.3 → 1.2 m above their eyes × tilt 5° → 20° down | Mascelli |
| `alone(who)` | head seen × the most of anyone else in frame 40% → 0 × size 1.6 → 0.6 person heights | Mascelli: space around a figure |
| `together(who…)` | all seen × the largest over the smallest 3 → 1.5 | Arijon: the two-shot |
| `scale(who, against)` | head seen × the big thing in frame 30% → 70% × its size over the person's 1.5 → 4 | FrameSeeker's scale shot |
| `detail(who, part)` | the part seen × its size 0.08 → 0.25 frame heights, falling again from 1.0 to 1.4 | Katz: the insert; Mascelli: the cut-in |

**The camera check.** Each panel's intent is tried with the camera before anything is drawn: a thing to convey is
*met* at 0.5. Two things met each alone but not together are a conflict, one not met even alone cannot be shown at
that instant (the pose or the facing hides it), and two panels with the same instant and intent are a repeat. Each
goes back to the storyboard model with the numbers; a conflict it cannot resolve drops the less important thing.

**Where the devices come from.** From the film literature, not from data: annotators do not agree on what a shot is
meant to convey (§4.5), so there is no labelled set to fit them to. Only the share of backs for withdrawn people is
measured; the low and high angles were measured and not found, and stay as the literature describes them, for a story
that asks for them. What was measured about intent, found and not found, is in §4.5.

![classroom: no intent; a holds power over b; b vulnerable, her face; a and b together](gallery/classroom-talk-intents.png)
![lab: no intent; she sees the tank; her face](gallery/lab-tanks-intents.png)

*Figure 3. The same scene, different intents, the search's best camera (the subject red, a white dot in front of each
face). Classroom, left to right: no intent; `power(a, b)`, from below a's eyes; `vulnerable(b)` with `face(b)`, from
above onto her bowed face (the face only half met, 0.49); `together(a, b)`. Lab: no intent; `sees(researcher, tank2)`;
`face(researcher)`.*

The full design of the intent layer (the vocabulary and its sources, how inserts change what is judged, pointing, the
state of the gaze work, what is open) is in [INTENT.md](INTENT.md).

### 3.4 The gray-box stage

The stage is deliberately plain, but it has to be right wherever a camera can tell.

- **Rooms** are fixed at the origin (a classroom 9 × 7 × 3 m unless the text says otherwise), so every panel of a
  strip is on the same set. A person placed outside the walls is refused, a camera outside them is rejected, and
  someone pressed against a tall box is moved out and noted. Buildings and vehicles take their real sizes.
- **Poses**: 114, from standing gestures (wave, bow, wipe tears, hold the head, phone call, umbrella) through two
  people (handshake, hug, slap, piggyback, princess carry), fighting, moving (sprint, trip, leap, climb), sitting,
  kneeling and lying (Appendix B). Most are written as directions of the body's parts with bone lengths fixed in code
  and the body set on the ground, so a pose cannot come out with the wrong proportions. The language model picks
  them by name.
- **Body parts**: the mannequins have hands and feet, and a shot can be about a part (eyes, chest, either hand or
  both, either foot or both). An insert is sampled near the part, must show it, and is judged on the part's size in
  the frame instead of the person's shot scale.
- **Glass** (tanks, capsules, windows) lets rays through for the camera's checks and has its shape in the depth map.

---

## 4. Evaluation

### 4.1 Protocol

**Reference shots.** Frames are sampled every 10 s from an episode and filtered by fixed rules (story footage, a
person at medium close-up or wider, a measurable ground, no sexualised framing, one frame per shot); then 15 are
drawn at equal intervals, with no hand-picking. Each is annotated by hand (horizon, people's crowns and feet) and
rebuilt as a gray-box scene with the camera that shot it, by single-view metrology.

**Measure.** The director's camera's percentile among the search's random valid cameras for that scene; "top 5%"
means the 95th percentile or above. Also: whether the search's own top 3 contain a camera near the director's. A
reference camera that breaks a hard constraint counts as a miss.

**Baselines.** Each ranks the same random cameras, under the same hard constraints, by one score: Liu et al.'s whole
composition score (with the paper's weights; the published method), or its rule-of-thirds term alone. Chance is 5% in
the top 5% and a median percentile of 50%.

**Held out.** The scorer was first built on two episodes from two studios. Each held-out episode below was annotated
first, then scored **once** with the scorer frozen at the named commit, and only then joined the development set.
After the second held-out episode the action shot-scale prior was changed (the episode showed that action shots are
wider); the next two were scored with that change already frozen. Before the last two, the scorer was changed using
all six earlier episodes (the camera-tilt prior, the mannequin's proportions, room floors, glass). The last two come
from series already used for development (same studios), so they are less independent than a new series would be;
their frames themselves were never seen. The latest four are the first run of the current scorer on series and
studios it had never seen: four episodes that their rights holders stream free on their official channels, chosen
before any frame was looked at, with the scorer and its priors frozen at `43523e0`.

The frames and annotations are not in the repository (copyrighted footage); the evaluation code is in `src/eval/`.

### 4.2 Results

<!-- gen:heldout-summary -->
| Director's camera in the top 5% | All held-out (10 episodes) | Latest held-out run (4 episodes, new series and studios) |
|---|---|---|
| **FrameSeeker's scorer** | **87 / 149 shots (58%)** | **38 / 60 (63%)** |
| Liu et al. 2010's composition score, same constraints, same cameras | 20 / 149 (13%) | 14 / 60 (23%) |
| Rule of thirds alone, same constraints, same cameras | 10 / 149 (7%) | 8 / 60 (13%) |
| Chance | 5% | 5% |
<!-- /gen -->

Per episode:

<!-- gen:heldout-episodes -->
| Held-out episode | Studio | Scorer frozen at | FrameSeeker: top 5% | Liu et al.: top 5% | Thirds: top 5% | FrameSeeker: top 3 |
|---|---|---|---|---|---|---|
| Oregairu S1 ep 12 | Brain's Base | `4996aa6` | 8 / 15 | 1 / 15 | 1 / 15 | 3 / 15 |
| Log Horizon ep 4 | Satelight | `763dc6c` | 5 / 14 | 0 / 14 | 0 / 14 | 5 / 14 |
| Mahouka ep 22 | Madhouse | `0d54cc0` | 12 / 15 | 1 / 15 | 0 / 15 | 4 / 15 |
| GATE ep 6 | A-1 Pictures | `0d54cc0` | 11 / 15 | 0 / 15 | 0 / 15 | 1 / 15 |
| Hyouka ep 16 | Kyoto Animation | `6c7a742` | 10 / 15 | 4 / 15 | 1 / 15 | 3 / 15 |
| Mahouka ep 25 | Madhouse | `6c7a742` | 3 / 15 | 0 / 15 | 0 / 15 | 0 / 15 |
| Tokyo Revengers ep 25 | LIDEN FILMS | `43523e0` | 10 / 15 | 7 / 15 | 1 / 15 | 6 / 15 |
| A Sign of Affection ep 1 | Ajia-do | `43523e0` | 11 / 15 | 5 / 15 | 4 / 15 | 6 / 15 |
| Gundam Reconguista in G ep 2 | Sunrise | `43523e0` | 10 / 15 | 1 / 15 | 2 / 15 | 6 / 15 |
| Shangri-La Frontier ep 1 | C2C | `43523e0` | 7 / 15 | 1 / 15 | 1 / 15 | 2 / 15 |
| **Total** | | | **87 / 149 (58%)** | **20 / 149 (13%)** | **10 / 149 (7%)** | 36 / 149 |
<!-- /gen -->

<!-- gen:heldout-medians -->
The baselines were computed with each frozen commit's own code, on the same cameras. Median percentile per episode, in the table's order: FrameSeeker 95 / 92 / 99 / 97 / 98 / 87 / 99 / 97 / 98 / 89%, Liu et al. 79 / 41 / 49 / 53 / 80 / 40 / 92 / 88 / 47 / 48%, thirds 76 / 49 / 63 / 47 / 81 / 71 / 74 / 84 / 73 / 66%.
<!-- /gen -->

The weakest episode (3 / 15) fails on the known weak spots, not new ones: backs and profiles (5 shots lose most on the
face-angle term), small figures in wide shots, subjects cut at a joint by the frame's edge, and one near top-down shot
whose pitch had to be estimated. The scorer was not changed for it.

**The latest run, read with its limits.** 38 of 60 (63%), median percentile 98%; no rebuild failed and no reference
camera was rejected by the hard constraints. What qualifies the number:

- *The first annotator also built the scorer, so the 60 frames were annotated twice more, blind.* Two further
  annotators were given only the written annotation rules and the gridded frames: nothing about the scorer, its
  terms or the first annotation. Their files were scored once each, unedited, with the same frozen scorer:

  | Annotator | Top 5% | Measured a horizon in | Same subject as the author | Same pass / fail as the author |
  |---|---|---|---|---|
  | The author | 38 / 60 | 25 frames | | |
  | Blind A | 39 / 60 | 21 | 53 / 60 | 49 / 60 (κ 0.60) |
  | Blind B | 39 / 60 | 18 | 53 / 60 | 55 / 60 (κ 0.82) |

  A and B agree with each other on 52 / 60 (κ 0.71). All three pass on 32 shots, none on 16, and at least two on
  40 (67%). The rebuilt camera differs little between annotators: the median gap is 0.5° to 1.5° of pitch and
  0.05 to 0.07 m of height, and the pitch differs by more than 10° on at most 3 shots. One of B's frames could not
  be rebuilt (feet marked on a machine, the mistake the author first made on the same frame) and counts as a miss.
  The blind annotators are instances of the same language model as the author, not people: they could not know
  what the scorer rewards, but they may share a way of misreading a picture.
- *Most cameras' tilt was estimated by eye.* 35 of the 60 shots show no level line the author could measure, so
  their pitch is an estimate; those reach 24 / 35, the 25 with a measured horizon 14 / 25. The blind annotators show
  the same split (27 / 39 against 12 / 21, and 29 / 42 against 10 / 18), so it comes from the shots, not from one
  annotator's hand: frames with floor lines or a far horizon are the wider ones, where the scorer is weaker.
- *Five rebuilds are poor.* Their reprojection error is above 50 px (people marked by the head only); they are
  counted as they came out, and four of them pass. Without the five it is 34 / 55 (62%).
- *Wide and action shots stay weak:* 1 of 5 establishing shots and 1 of 4 action shots, against 36 of 51 for the
  rest. The action shots are too few to say more.
- *The baselines do better here than before* (Liu et al. 23%, thirds 13%), mostly on the two dialogue-heavy
  episodes, where a subject near a third line at a medium distance is common.
- 13 of the 60 sampled frames were replaced by the rule (close-ups; a head above 285 px of the 540 counts as one,
  a line fixed while annotating and before any scoring). One annotation was corrected after the first attempt to
  run stopped on it (two people standing on a machine had been given feet on the ground); nothing had been
  summarised at that point and no score informed the correction.

By part of the score, as §6.1 asked: the priors alone put the director's camera in the top 5% for 18 / 60 (30%),
the terms that are not priors for 26 / 60 (43%), together 38 / 60. Out of sample the priors carry less than they do
in sample (48%), the other terms about the same (46%).

### 4.3 After the held-out runs

The held-out episodes then joined the development set. Two terms were revised from the data: the face-angle table
was re-measured against the search's random cameras, and the joint-cut term was dropped. With no unseen episodes
left, the change was checked by leave-one-episode-out cross-validation (each table estimated without the episode it
is tested on): 75 / 119 in the top 5% against 72 / 119 for the version before, no episode worse. Five variants were
tried and the best kept, so that gain is somewhat optimistic.

Three more episodes have since joined the development set, and the priors of §3.2 were measured on all eleven,
with one rule for every quantity (before, each was a table written from its own count). In sample, for reference,
and with each episode scored by priors measured on the other ten (leave one episode out):

| On all 163 rebuilt shots (164 annotated, 1 rebuild failure) | FrameSeeker | FrameSeeker, leave one episode out | Liu et al. | Thirds |
|---|---|---|---|---|
| Director's camera in the top 5% | 109 (67%) | 109 (67%) | 23 (14%) | 15 (9%) |
| Median percentile | 98% | 98% | 61% | 71% |
| Director's camera among the search's top 3 | 49 | 52 | 12 | 5 |

The hand-written tables they replaced gave 107 in the top 5% and 53 in the top 3, in sample; no episode differs by
more than one shot. The top 3 moves by a few shots between runs that differ only in the search's random cameras
(49 and 52 above), so it is reported but not compared on.

**What carries the signal.** The priors are measured against the same random cameras the director's camera is ranked
among, so part of that ranking is theirs by construction; and about four in ten of those cameras are more than 2 m
above the ground, where directors seldom go. Two checks on the same 163 shots, in sample: ranking by parts of the
score (an unweighted geometric mean of the terms kept), and ranking among fewer cameras (`npm run eval` prints both).

| Director's camera in the top 5%, ranked among | Full score | Height, tilt and roll priors only | The five priors only | Without the priors |
|---|---|---|---|---|
| all random valid cameras | 109 (67%) | 35 (21%) | 78 (48%) | 75 (46%) |
| those 0.3–2.5 m above the ground | 100 (61%) | 17 (10%) | 62 (38%) | 51 (31%) |
| those within 0.3 m of the director's own height | 90 (55%) | 14 (9%) | 32 (20%) | 50 (31%) |

The result does not rest on beating cameras nobody would use: among cameras at the director's own height the full
score still puts the director's camera in the top 5% for 55% of the shots. Nor is it the priors alone: the terms
that are not priors reach 46% by themselves, the priors 48%, the two together 67%. The priors' share is the one that
was fitted to this very contrast, so the other terms' share is the safer evidence.

**Its held-out measurement is the latest run of §4.2:** 63% on four unseen series, against 67% in sample.

### 4.4 Discussion

- Neither picture-plane measure, the published one or its simplest rule, separates the director's camera from the
  others: both sit near chance. That is not a fault of Liu et al.'s method, which scores how a photograph is arranged
  on its plane. Choosing a camera is mostly about what that plane cannot see: how far, how high, from which side, at
  what tilt. The scorer's other terms carry the signal.
- Each held-out figure belongs to the version frozen for it; only the latest (38 / 60) belongs to the current
  scorer, and it is the only run on series and studios the scorer had never seen.
- 149 held-out shots from ten episodes is a small sample and every episode is anime. Only the latest 60 have been
  annotated by more than one annotator.
- Backs and wide shots stay weak, and the data says why: directors choose them less often than a random camera
  would, so a prior learned from what directors usually do ranks them low. Telling when a back is the right shot is a
  question of intent, not of composition (§3.3).
- "Top 3" is a harsh measure: there is usually more than one good camera, and the search's best is often a
  different, equally valid one (one episode: 11 / 15 in the top 5%, 1 / 15 in the top 3).
- Other known weak spots: the shot scale of action scenes; a person lying down can be "visible" from a camera that
  cannot read them.

### 4.5 The intent layer: what was measured

§4.1–4.4 test the camera score. The intent layer cannot be tested the same way, and the second row below says why.
The moments, passages and shots come from the same anime episodes as §4. The annotators worked from a written
description of each moment and a gray-box sketch from a fixed high view, never the director's frame; two more people
took part but answered a different question (how the description singled people out) and were left out.

| Question | Data | Result | Used |
|---|---|---|---|
| **Whom should the viewer watch** in this moment? | 30 moments, each described in words (world facts only, no framing, no names), 4 annotators | agreement well above chance: pairwise overlap 0.43–0.69 against about 0.30 | the majority answer is the attention label below |
| **What must the moment make the viewer understand?** (the vocabulary of §3.3, plus a few kinds) | the same 30 moments and annotators | **at chance**: overlap 0.14–0.21 against 0.14–0.18 with the answers shuffled across moments; each annotator favoured their own kinds | no: not a standard |
| Is the watched person the one the **director's frame** makes biggest or most central? | the 23 of the 30 with more than one person, against the director's frames | no: largest head 12 / 23, nearest the centre 10 / 23, against 10.5 by chance; the watched person is often seen from behind | |
| Is the watched person the one **the others face**? | the same 23 | yes: 11 of 14 such cases against 5.9 by chance (p 0.005); people pointed at by 0 / 1 / 2 or more others (gaze, approach, aim, speech) get 1.4 / 2.4 / 3.1 of 4 votes | a note when the storyboard's subject is not the one the others point at |
| Do directors show a person **who grieves or walks away from behind** more often? | every shot of 26 passages from 3 episodes, chosen from the transcripts and frozen before any frame was seen; labelled blind | yes: 29% against 15% in everyday talk (p 0.005 over passages); as the shot's subject 12.6% against 4.7% | yes: the withdrawn subject's back share (§3.3) |
| Should the face-angle prior weigh less **when the intent does not name the face**? | the 30 annotated moments, then 119 shots with intents written from text; confirmed on 45 new shots frozen beforehand | the direction holds (backs far commoner when the face is not named), but no weighting beat the current prior out of sample, and the reasons for a back read from the text **failed confirmation** on the new shots | no |
| **Low angle for power, high angle for vulnerability**? | 652 shots of 44 passages from 9 episodes (someone scolds, orders or threatens, against everyday talk), within the same person, blind | no large effect: the dominant person from below 31% against 28% (p 0.40); the subordinate from above 18% against 26%, the wrong way. The camera follows the people's height and stance | devices kept for a story that asks for them |
| Is the dominant person **on the right of the frame, drawn bigger or higher**? | the same 44 passages: 1077 labels of where a person is and faces, 425 of a pair in one frame; two blind rounds, calibrated on frames of known truth | not at the bar set beforehand (p < 0.01). On the right when both are in frame: 63% against 47% in everyday talk (p 0.12 over 18 passages); in the right half 64% against 43% (p 0.13). Head bigger 50%, higher 51%: nothing | no |
| Is the camera at **the other party's eye line**? | 23 frames where two people's eyes differ in height | no: it predicts the camera's height worse than a fixed height (0.39 against 0.33 m mean error) | no; a camera-height prior instead (§3.2) |

**The angle result and the literature.** Films are said to shoot power from below, and outside film this has been
measured: Giessner et al. (2011) found powerful people shown from below more often in press and stock photographs,
mostly where the context was about power, and people choosing pictures did the same. Baranowski and Hecht (2018)
filmed actors at three heights: trust was highest at eye level, and the angle changed no rating of personality.
Tomino (2024) states the rule (a low angle reads strong, a high one weak) and then why anime departs from it: a
slight low angle is hard to draw, and some designs cannot be drawn from below at all. So the result here is of what
directors of one medium chose, not of what viewers perceive, and with 114 and 141 shots a small effect (the 3 points
observed) is not excluded.

**Sides and staging.** Tomino (2024) also gives the screen's two sides a meaning: the right is the upper side, where
the strong stand, facing left. The numbers lean his way (the dominant person further right in 63% of two-person
shots, in the right half 64% of the time against 43% for the same people in everyday talk) but do not reach the
bar, and the reason is in how a scene is shot: the line fixes who is on which side for a whole passage, so a passage
is one choice, not one per shot. Of 18 passages the dominant person is mostly on the right in 11, and in 13 the side
never changes. Some 60 passages would be needed to tell an effect of this size from none. The subordinate person
shows nothing (63% on the left against 61%). The staging a director might use instead of the angle, the dominant
person bigger or higher in the frame, is not there either (50% and 51%); in everyday talk the same pairs show 73%
and 87%, which is the people's own height and posture, as with the angle. The labels are a model's, checked against
rendered frames of known truth (side swapped 0 of 105, facing 5 of 84, pair comparisons 1 of 42 to 1 of 87), not
people's.

**What follows.** People agree on whom a moment is about, and the cue for it (who the others face) is in the scene,
not in the director's frame. They do not agree on what a moment is for, so an intent has no ground truth to evaluate
against, and the intent layer has no end-to-end evaluation: there is no set of shots labelled "this is what the
director wanted the viewer to understand" that two people would label alike. Its devices come from the literature,
and only one of the two it was possible to measure was found in these films. The intent layer is a way for a story to
ask for a shot, and the camera check makes sure what is asked can be shown; whether a director would have asked for
the same is open. Samples are small (30 annotated moments, 4 annotators, one medium).

---

## 5. Rendering

FrameSeeker's output is a camera and maps; any renderer that can follow depth and pose can draw from them. Two forms
exist.

**Outlets.** The [export format](EXPORT.md) and the [ComfyUI nodes](../comfyui/README.md) give every shot's plan as
files or ComfyUI outlets (depth, line art, OpenPose, a mask and the scene's words per person and thing, the camera)
and stop there: which model draws it, and how, is left to whoever wires them. The export also holds each panel's
stage as a 3D file (glTF) with the chosen cameras in place, for an artist who would rather draw over the layout in
a 3D tool than hand it to a model.

**An adapter inside the pipeline.** A renderer gets the scene, the shot and its maps, and writes its own prompt. The
first adapter (SDXL + ControlNet on ComfyUI) is archived on branch
[`archive/phase6-sdxl-comfy`](https://github.com/TaihouKai/FrameSeeker/tree/archive/phase6-sdxl-comfy) (tag
`phase6-sdxl-comfy-v1`). Some of its pictures, each beside the gray-box shot it was drawn from:

![beam clash: gray box and render](rendered/beam-clash.jpg)
![classroom, low angle: gray box and render](rendered/classroom-talk-2.jpg)
![lab tanks: gray box and render](rendered/lab-tanks.jpg)

What it learned, as requirements for the next renderer:

- **Each thing's words only in its own region.** People, effects, structures and the labelled parts of the set each
  get their own prompt inside their own mask; the free-text description of the place never reaches a wall. With
  everyone in one prompt, hair and gender swapped between people, "melting" melted whatever the model chose, and
  "evening light through the windows" put windows on gray-box walls.
- **Which way someone faces comes from the pose, not the depth.** A featureless mannequin has the same depth front and
  back; a person seen from behind gets no expression words.
- **The set loosely, the people firmly.** Firm depth on bare stand-in walls fights the prompt (windows painted flat).
- **Thin effects need more than structure maps.** A beam is a few pixels of depth; a colour hint helped.
- **Glass**: its shape in the depth, except over a person behind it.
- **Measure, then pick.** The image model leaned to drawing girls, and no prompt lever fixed it. Drawing 4 candidates
  and measuring each with existing instruments (a pose detector for who is where and facing which way, an image
  tagger for each person's gender), compared with the plan by plain geometry, picked a right picture whenever there
  was one.

---

## 6. Limitations and open questions

What the results above do and do not establish, grouped by where the limit lies. Each item states the limit, why it
exists, and what would address it.

### 6.1 The evidence

- **The current scorer has one held-out result, and no human annotator but its author.** Frozen and run once on
  four episodes of series and studios it had never seen, it puts the director's camera in the top 5% for 38 of 60
  shots (63%; §4.2), close to its 67% in sample. Two blind re-annotations give 39 and 39 and agree with the author
  on 49 and 55 of the 60 shots, but they were made by instances of the same language model. *Needs:* annotation by
  people.
- **One medium, a narrow sample.** 164 reference shots from eleven anime episodes, 15 per episode. The sampling rules
  that make a frame measurable (a person at medium close-up or wider, a visible ground, no hugs or bent poses) leave
  out close-ups and inserts and thin out backs, so the priors describe the shots that can be rebuilt, not every shot.
  *Needs:* live-action and other studios; a rebuild that handles close-ups.
- **The rebuild assumes.** Single-view metrology needs known sizes: a person is taken as 1.6 m unless known
  otherwise, the head as 0.15 of that, and the focal length as 35 mm, because no frame gave two usable vanishing
  points. A child, a seated person or a long lens therefore moves the rebuilt camera. *Effect:* camera height and
  distance are only as right as these defaults; the focal length cannot be studied at all (§3.2).
- **The priors are fitted to the contrast the measure uses.** They are ratios against the search's random cameras,
  and the measure ranks the director's camera among those cameras. Ranked by the priors alone the director's camera
  is in the top 5% for 48% of the shots, in sample; the terms that are not priors reach 46% alone (§4.3). Held
  out, the same split gives 30% for the priors alone and 43% for the other terms (§4.2).
- **Long shots are over-represented, with little effect.** A frame every 10 s finds a 20 s shot always and a 2 s
  shot one time in five: the reference shots last 5.7 s at the median, all shots of the eleven episodes 2.2 s (by
  detected cuts). Weighting each shot by the inverse of its chance of being sampled moves the priors' counts by a
  few shots and the result by one (110 in the top 5% against 109); weighting the measure itself gives 73% against
  67%, the short shots ranking higher (19 of the 22 under 3 s). The priors were left unweighted. What the weights
  cannot restore is the kinds of shot the sampling rules exclude (the next item).
- **The measure is a ranking.** "The director's camera in the top 5% of random valid cameras" says the score prefers
  what directors chose over chance; it does not say the search's own best camera is as good as the director's. The
  direct measure, the director's camera among the search's top 3, is harsh (more than one camera is good) and moves
  by a few shots between runs (§4.3).

### 6.2 The camera score

- **It rewards the common choice.** The priors are frequencies, and what is common is partly what is cheap to make
  (§3.2), so a shot directors use rarely (a back, a wide
  emotional shot, a high camera) scores low unless an intent asks for it (§4.4). This is by design, but it means the
  score cannot tell a rare shot that is right from one that is wrong; only the intent layer can, and §6.3 limits it.
- **Some terms are stated rules, not measured ones.** Foreshortening of the action line and the aspect ratio have no
  source in the literature or the data (§3.2); the weights are set by hand, and fitting them to the reference shots
  did not do better, which says they are not the bottleneck, not that they are right.
- **What the stage does not have, the score cannot judge.** There is no light (mood, silhouette, the eye led by
  brightness), no leading lines, and a person lying down counts as visible from a camera that cannot read them.
  *Needs:* a lighting layer after the camera is chosen; lines as preferences.
- **Rare shots depend on the random cameras.** A shot few random cameras can make (a face read past someone close in
  front of it) is found only from a start near it. Tripling the random cameras (12 000, affordable since the ray
  casting has a bounding volume hierarchy) raised the worst of six seeds from 0.31 to 0.59 on the last panel of the
  strip in §1.1 and from 0.79 to 0.82 on average; the best stays near 0.75. One run each.

### 6.3 The intent layer

- **No end-to-end evaluation, and no ground truth to build one.** Annotators agree on whom a moment is about but not
  on what it is for (§4.5), so no set of shots labelled by intent exists to test against. *Open:* whether intent can
  be asked in a form people answer alike, or whether attention (which they do agree on) is the part to evaluate.
- **The devices are from the literature.** Of those that could be measured, the share of backs for someone who
  grieves or leaves was found; the low and high angles, and the side of the frame, were not (§4.5). The device weights, the preference for the
  first thing to convey and the insert's size band are first choices.
- **A language model writes the intent.** Its answer is checked against the scene and the camera (§3.3), but where its
  judgement could be compared with people's (when the face matters, why someone is shown from behind) it did not
  match.
- **The camera moves, the people do not.** A director stages the people for the shot (who stands, who is in front,
  who turns away) before placing the camera; here the storyboard model places them once per panel and the intent
  only chooses a camera. `power` has one device, the low angle, which these films did not use (§4.5). The two
  stagings that were measured for it, the dominant person bigger or higher in the frame, were not found either, and
  the right side of the frame only as a tendency (§4.5), so none was added. *Needs:* other stagings to measure (who
  stands and who sits, who is in front, who turns away), on more passages, and a way for an intent to change the
  placement.
- **Across cuts.** Only the side of the line is chosen for several panels at once (§3.1). Cutting panel by panel
  with every continuity rule costs little against no rule at all (on six saved strips, 0.06 in the sum of the four
  panels' log scores on average, half of it now recovered by choosing the side), so a full search over sequences
  (Galvane et al. 2015, by dynamic programming) has little left to gain on these rules. What is missing is what the
  rules do not say: nothing rewards a shot for differing from those before it, though contrast between shots raises
  intensity and likeness lowers it (Block 2008), so a back after three faces counts no more than a fourth face; and
  intents that span several panels (each shot closer as tension rises) are not modelled.

### 6.4 The stage and the picture

- **The poses are written by hand** (114, Appendix B), not captured; for a pose the library lacks, the language model
  picks the nearest by name.
- **The picture is not evaluated.** FrameSeeker's output is the camera and its maps (§5). Whether a renderer follows
  them, and whether the picture keeps what the shot was for, is measured only by the first adapter's informal
  lessons.

### 6.5 What would settle the most

1. Annotation of the held-out shots by people: the blind re-annotations agree with the author's, but all three
   come from one language model (§6.1).
2. Reference shots beyond anime, with close-ups and inserts (§6.1).
3. An intent question people answer alike, so the intent layer can be tested end to end (§6.3).
4. A lighting layer, the largest device films have that the stage lacks (§6.2).

---

## References

- Arijon, D. (1976). *Grammar of the Film Language*. Focal Press.
- Baranowski, A. M., Hecht, H. (2018). Effect of camera angle on perception of trust and attractiveness. *Empirical
  Studies of the Arts*.
- Bares, W., Thainimit, S., McDermott, S. (2000). A model for constraint-based camera planning. *AAAI Spring Symposium
  on Smart Graphics*.
- Bian et al. (2026). *Look-Before-Move*: directorial intent as a semantic observation contract for viewpoint search.
- Block, B. (2008). *The Visual Story*, 2nd ed. Focal Press.
- Bordwell, D. (1997). *On the History of Film Style*. Harvard University Press.
- Christie, M., Olivier, P., Normand, J.-M. (2008). Camera control in computer graphics. *Computer Graphics Forum*
  27(8).
- Cutting, J. E. (2015). The framing of characters in popular movies. *Art & Perception* 3(2).
- Galvane, Q., Ronfard, R., Lino, C., Christie, M. (2015). Continuity editing for 3D animation. *AAAI 2015*.
- Giessner, S. R., Ryan, M. K., Schubert, T. W., van Quaquebeke, N. (2011). The power of pictures: vertical picture
  angles in power pictures. *Media Psychology* 14(4).
- Gutmann, M. U., Hyvärinen, A. (2012). Noise-contrastive estimation of unnormalized statistical models, with
  applications to natural image statistics. *Journal of Machine Learning Research* 13.
- Jhala, A., Young, R. M. (2005). A discourse planning approach to cinematic camera control for narratives in virtual
  environments. *AAAI 2005*.
- Jiang, H., Wang, B., Wang, X., Christie, M., Chen, B. (2020). Example-driven virtual cinematography by learning
  camera behaviors. *ACM Transactions on Graphics* 39(4).
- Katz, S. D. (1991). *Film Directing Shot by Shot*. Michael Wiese Productions.
- Lai, Wu, Sanokho, Christie, Li (2014). A pattern-based tool for creating virtual cinematography.
- Lino, C., Christie, M. (2015). Intuitive and efficient camera control with the Toric space. *ACM Transactions on
  Graphics* 34(4).
- Liu, L., Chen, R., Wolf, L., Cohen-Or, D. (2010). Optimizing photo composition. *Computer Graphics Forum* 29(2)
  (Eurographics 2010).
- Mascelli, J. V. (1965). *The Five C's of Cinematography*. Cine/Grafic Publications.
- Ronfard, R. (2021). Film directing for computer games and animation. *Computer Graphics Forum* 40(2).
- Tomino, Y. (2024). *映像の原則* (The Principles of Moving Images), revised 2nd ed. Kinema Junposha.

---

## Appendix A: gallery

Single instants: every scene in [`scenes/`](../scenes/), run through phases 3–5 (`npm run gallery -- scenes/*.json`;
deterministic, no model, no network), none left out. These scenes carry only the coarse shot type, no intent. For
each: the top three shots as gray-box previews (people in colours, the focus in red, a thirds grid), and the first
shot's structure maps, which is what a renderer receives: depth, line art / OpenPose, region masks. The scores and
cameras of every shot are in [`gallery/gallery.json`](gallery/gallery.json).

<details open>
<summary><b>Classroom talk</b>: after class, one student talks and smiles, the other listens with arms crossed, doubtful (emotion)</summary>

![classroom talk: top three shots](gallery/classroom-talk-shots.png)
![classroom talk: structure maps of the first shot](gallery/classroom-talk-maps.png)
</details>

<details>
<summary><b>Rooftop strike</b>: on an office rooftop at night, a punch, and the other side-steps it (action)</summary>

![rooftop strike: top three shots](gallery/rooftop-strike-shots.png)
![rooftop strike: structure maps of the first shot](gallery/rooftop-strike-maps.png)
</details>

<details>
<summary><b>Beam clash</b>: an empty street between glass towers at sunset; a beam from one hand grazes the other's head and melts the tower behind (scale)</summary>

![beam clash: top three shots](gallery/beam-clash-shots.png)
![beam clash: structure maps of the first shot](gallery/beam-clash-maps.png)

A scale shot: the person is meant to be small against the street, the beam and the melting tower.
</details>

<details>
<summary><b>Gantry</b>: standing on a steel gantry over a city street, a figure points and lightning leaps from the hand (scale)</summary>

![gantry: top three shots](gallery/reference-truss-shots.png)
![gantry: structure maps of the first shot](gallery/reference-truss-maps.png)
</details>

<details>
<summary><b>Look back</b>: a quiet residential street at sunset; someone looks back over the shoulder (emotion)</summary>

![look back: top three shots](gallery/street-lookback-shots.png)
![look back: structure maps of the first shot](gallery/street-lookback-maps.png)
</details>

<details>
<summary><b>Lab tanks</b>: an underground lab at night: a researcher faces a row of glass tanks, her assistant behind her (reveal)</summary>

![lab tanks: top three shots](gallery/lab-tanks-shots.png)
![lab tanks: structure maps of the first shot](gallery/lab-tanks-maps.png)

The tanks are glass: the people behind them stay visible to the camera's checks.
</details>

<details>
<summary><b>Ward</b>: a dim hospital ward at night: a girl stands by three children asleep in glass life-support capsules (emotion)</summary>

![ward: top three shots](gallery/ward-pods-shots.png)
![ward: structure maps of the first shot](gallery/ward-pods-maps.png)

A known weak spot: from this low a camera the children lying down are visible, but hard to read.
</details>

## Appendix B: the pose library

All 114 poses, in order (`npm run gallery -- --poses`; names in [poses.txt](gallery/poses.txt)).

![every pose in the library, seen from the front three-quarters](gallery/poses.png)
