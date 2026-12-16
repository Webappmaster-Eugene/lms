import styles from './Skeleton.module.css'

type Shape = 'rows' | 'cards' | 'table' | 'form' | 'text' | 'code' | 'diagram' | 'slide' | 'line'

type Props = {
  label: string
  shape?: Shape
  count?: number
  className?: string
  showLabel?: boolean
}

/** Один статус на весь блок, в том числе в админке Payload без Tailwind. */
export function Skeleton({ label, shape = 'rows', count = 3, className, showLabel }: Props) {
  return (
    <span role="status" className={className ?? styles.root}>
      <span className={showLabel ? undefined : styles.label}>{label}</span>
      <span aria-hidden="true" className={`${styles.body} ${styles[shape]}`}>
        {Array.from({ length: count }, (_, index) => (
          <span key={index} className={styles.item} />
        ))}
      </span>
    </span>
  )
}
