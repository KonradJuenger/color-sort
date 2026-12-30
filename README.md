# Color Sort

Explore an image as a map of individual pixels. The app runs entirely in the browser, including clustering and PNG export. It has no build step, backend, CDN or API key.

## Run locally

Serve the repository over HTTP so the browser can load ES modules and the module worker.

```sh
python3 -m http.server 8080
```

Open the root of that server in a modern browser. Run the algorithm tests with Node.js 24 using `node --test layout.test.mjs`.

## Publish later on GitHub Pages

Once these files are on GitHub, open **Settings → Pages**, choose **Deploy from a branch**, select the branch containing the app and **/ (root)**, then save. All asset and worker URLs are relative, so a project path such as `/color-sort/` works. No deployment runs automatically from this repository.

## Explore

Upload, drop or paste an image, or choose another sample from the thumbnail menu. Try OKLab first. Drag the flat map to pan or the 3D cloud to rotate. Scroll or pinch to zoom. Click the percentage to reset. With the canvas focused, use arrow keys, +, − and 0. Hover to inspect RGB hex and the percentage of pixels in that pixel's cluster. Select a particle to copy its hex value.

The browser decodes to 8-bit sRGB and composites transparency onto black. The working image keeps its dimensions up to 4,194,304 pixels and 8,192 pixels per side. Larger images are scaled down proportionally and marked as resized. The displayed dimensions describe the working image. A very dark shade can be hard to see on black. Pure black particles have a subtle screen outline where space allows.

**2D export** writes one opaque sample per working pixel and leaves unused cells transparent. This preserves the complete working color histogram, including repeated shades and black. The PNG contains the full layout, independent of screen zoom or mobile rotation. At overview scale several samples can occupy the same screen pixel. The renderer picks an individual color instead of averaging. **3D export** captures the visible view, where occlusion is intrinsic.

## What kind of dimensionality reduction is this?

The broad problem is **nonlinear dimensionality reduction**. Grouping similar shades is **color clustering**. A palette that replaces a group by a representative color is called **color quantization**. Here the original samples survive. Requiring a distinct 2D slot for each item makes this a **similarity-preserving grid layout** problem, also called **grid sorting**. A good layout preserves local similarities as far as possible. No flat arrangement can preserve all pairwise distances for arbitrary 3D data.

| Method | When to try it | How it works here |
| --- | --- | --- |
| K-means | Find compact groups whose sizes follow the image | Seed with k-means++, fit 12 Lloyd iterations on a deterministic stratified sample of up to 10,000 pixels, then assign every pixel to its nearest center. Very rare shades can miss out on a separate center. |
| Median cut | Compare broad ranges and show more balanced populations | Repeatedly split a box at the median of its widest channel, prioritizing population times channel range. Tied shades can straddle a split. |
| Sorted grid | Compare neighborhoods without choosing a cluster count | Recursively match color partitions to rectangular regions. Refine them using progressively smaller box means and pairwise assignment swaps inspired by FLAS. Only positions change. |
| FLAS | Optimize smooth local neighborhoods | Start with the same recursive partitions, then solve exact local assignment problems across shrinking neighborhoods. |
| SOM | Explore a learned 2D color manifold | Train a batch self-organizing map, balance its occupancy on a grid, and refine nearby cells with local assignment. |

For the first two modes, the slider is a target. Uniform inputs or repeated colors can yield fewer usable groups. The app places group centers with a custom stress layout inspired by metric multidimensional scaling. Desired distances depend on the selected color metric, with extra repulsion to make room for populous groups. Seeded scatter, a smooth warp and collision resolution give every sample a distinct location. **Interpret the groups and their populations.** Within-group shapes, gaps, orientation and individual point positions are layout choices. They do not measure variance or additional features of the source image. The sorted grid instead optimizes individual neighborhoods. Its two-item swaps approximate the larger local assignment problems solved by FLAS.

### Advanced layouts

**FLAS** is a browser-oriented variant of Fast Linear Assignment Sorting. At each scale, a masked box filter computes a target shade for every occupied slot. A randomly shifted tiling and shuffling within each tile divide the slots into groups of up to eight. A Hungarian solver finds the exact minimum squared-distance permutation within each group. The result is a local optimization with no guarantee of a globally optimal grid. Unlike the authors’ random-start example, this variant starts with a recursive color partition and gives every pixel a turn per sweep. Large images use fewer sweeps.

**SOM** trains a 12 × 8 lattice over 20 batch updates, sampling up to 8,192 pixels per update. A Gaussian neighborhood narrows from 4 to 0.45 lattice units. Every pixel finds its closest learned color and a small offset along the local lattice axes. Recursive splits balance the learned positions against grid capacity. A few rounds of local assignment smooth the resulting boundaries. These extra steps let many pixels share a winning neuron while keeping every pixel distinct.

**Neighbor ΔE** is 100 times the mean Euclidean OKLab distance across occupied horizontal and vertical neighbors, regardless of sorting space. Each pair counts once. Compare the same image at the same working resolution. This only measures immediate neighbors. It cannot tell you if distant clusters are well placed or whether an arrangement looks better. It differs from the multiscale DPQ metric in the FLAS paper.

For the bundled Afterglow sample decoded with ImageMagick and sorted in OKLab, the mean scores were 1.78 for Sorted grid, 0.69 for FLAS and 0.68 for SOM. Browser image decoding can change the numbers. No layout is guaranteed to win on every image.

In 3D the actual coordinates are shown. RGB uses encoded channels. OKLab and CIELAB use D65 with lightness vertical and CIELAB coordinates divided by 100. HSV uses a cylinder with coordinates (S cos H, V, S sin H), so red hues meet across the angular seam. The same coordinates determine Euclidean similarity in the flat modes. OKLab and CIELAB approximate perceptual differences. RGB and HSV can provide quite different groupings.

## Literature and alternatives

- [Barthel et al., Improved Evaluation and Generation of Grid Layouts Using Distance Preservation Quality and Linear Assignment Sorting (2023)](https://doi.org/10.1111/cgf.14718) and the [authors' color experiments and reference implementations](https://github.com/Visual-Computing/LAS_FLAS). The closest match to the one-slot-per-pixel requirement. LAS uses global assignment, FLAS uses local assignments for speed. Their distance preservation quality metric compares layouts across neighborhood sizes.
- [Heckbert, Color Image Quantization for Frame Buffer Display (1982)](https://doi.org/10.1145/800064.801294) describes median cut for palette construction. [Arthur and Vassilvitskii, k-means++ (2007)](https://theory.stanford.edu/~sergei/papers/kMeansPP-soda.pdf) explains distance-weighted seeding. Both group colors, and both still need a layout stage.
- [Kohonen, Self-organized formation of topologically correct feature maps (1982)](https://doi.org/10.1007/BF00337288) and [MiniSom](https://github.com/JustGlowing/minisom). A self-organizing map learns an ordered sheet of representative colors. Many pixels can have the same winning neuron, so Color Sort adds capacity balancing after training.
- [McInnes et al., UMAP](https://github.com/lmcinnes/umap/blob/master/doc/how_umap_works.rst) and [van der Maaten and Hinton, t-SNE (2008)](https://www.jmlr.org/papers/v9/vandermaaten08a.html) are useful for exploring neighborhood structure. Neither guarantees one pixel per slot or faithful cluster areas. They are alternatives, not modes included in this app.
- [Ottosson, A perceptual color space for image processing (2020)](https://bottosson.github.io/posts/oklab/) gives the OKLab transforms.

The three sample images were generated for this app. The locally hosted Inter subset is distributed under the [SIL Open Font License](assets/OFL.txt).
