import { Schema } from 'mongoose';
import {
  embeddedSchemaOptions,
  optionalText,
  requiredText,
  webAddressRule,
} from '#database/data-rules';

/** The longest text alternative of an image (`DATABASE_DESIGN.md` Section 6.0, FR-VAL-012). */
export const TEXT_ALTERNATIVE_MAX_LENGTH = 200;

/**
 * The Image structure of `DATABASE_DESIGN.md` Section 6.0, without the cover flag. The flag exists
 * only on project images, so the milestone that stores project images adds it to its own copy.
 * An image is never an entity: it is kept inside the record that uses it, and the file itself is
 * in the media service.
 */
export interface ImageFields {
  assetId: string;
  assetAddress: string;
  textAlternative?: string;
  isDecorative: boolean;
}

/**
 * DV-013: every image has a reference and a web address, and a text alternative of up to 200
 * characters, which is required unless the image is marked decorative.
 *
 * The conditional rule reads `isDecorative` from the structure itself, so it holds when the image
 * is created and when the whole image is replaced on an existing record.
 */
export function createImageSchema(): Schema<ImageFields> {
  return new Schema<ImageFields>(
    {
      assetId: requiredText(),
      assetAddress: { ...requiredText(), validate: webAddressRule },
      textAlternative: {
        ...optionalText(TEXT_ALTERNATIVE_MAX_LENGTH),
        required: [
          function (this: { isDecorative?: boolean }) {
            return this.isDecorative !== true;
          },
          'A text alternative is required unless the image is decorative.',
        ],
      },
      isDecorative: { type: Boolean, required: true, default: false },
    },
    embeddedSchemaOptions(),
  );
}
