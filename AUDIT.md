# AUDIT

The scan flow works conceptually, but the guidance experience felt too generic to be reliable. The reference circle often seemed misaligned with my actual face and mouth position, so I was never confident that I was capturing the correct area. A better approach would be to calibrate the guide from an initial reference photo of the user’s face or mouth instead of relying on a fixed overlay for everyone.

The UX during capture was also confusing. At several points, the AI appeared to treat skin or non-tooth areas as the target region, which made the instructions feel inaccurate. A teeth-specific outline, along with clearer examples for front, upper, and lower angles, would likely reduce user error and make the scan feel more trustworthy.

The results experience also needs stronger explainability. The system flagged ulcers and cavities that I do not believe are present, but it did not show why. Adding annotated screenshots or highlighted regions for each suspected issue would make the output easier to evaluate and increase trust in the diagnosis.

From a technical perspective, mobile camera stability is only part of the challenge. The larger problem is consistent framing across different faces, distances, and angles. Personalized alignment guides, stronger positional feedback, and better visual references for each scan angle would likely improve both scan quality and model accuracy.
