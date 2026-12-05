import { cva } from "class-variance-authority";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full text-sm font-medium ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/90",
        destructive: "bg-destructive text-destructive-foreground hover:bg-destructive/90",
        // A soft button: one tone above the surface it stands on, no line.
        outline: "bg-muted text-foreground hover:bg-muted/70",
        secondary: "bg-secondary text-secondary-foreground hover:bg-secondary/80",
        ghost: "hover:bg-muted hover:text-foreground",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: "h-10 px-4 py-2 touch:h-11",
        sm: "h-9 px-3.5 touch:h-10",
        lg: "h-11 px-8 touch:h-12",
        // Icon buttons grow on touch screens (the glyph too); the smaller ones keep a 44px tap area as well.
        icon: "h-10 w-10 tap-area touch:h-11 touch:w-11 touch:[&_svg]:size-[18px]",
        "icon-sm": "h-8 w-8 tap-area touch:h-10 touch:w-10 touch:[&_svg]:size-[18px]",
        "icon-xs": "h-7 w-7 tap-area touch:h-9 touch:w-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export { buttonVariants };
