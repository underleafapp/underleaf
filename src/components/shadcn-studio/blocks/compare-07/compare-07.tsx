import type { ReactNode } from 'react'

import { Card } from '@/components/ui/card'

type ComparisonData = {
  features: {
    name: string
    column1: string | ReactNode
    column2: string | ReactNode
  }[]
  column1Header: {
    icon?: string | { light: string; dark: string }
    title: string
  }
  column2Header: {
    icon?: string | { light: string; dark: string }
    title: string
  }
}

const CompareUILib = ({ data }: { data: ComparisonData }) => {
  return (
    <Card className='overflow-hidden overflow-x-auto py-0'>
      <table className='w-full'>
        <thead>
          <tr className='bg-primary/5 border-b'>
            <th className='w-36 p-3 text-left text-xs font-semibold text-muted-foreground/70 tracking-wider uppercase sm:w-44'>
              Features
            </th>
            <th className='bg-primary/[0.02] w-36 p-3 text-left text-xs font-semibold text-foreground tracking-wider uppercase sm:w-44'>
              <div className='flex items-center gap-2'>
                {data.column1Header.icon &&
                  (typeof data.column1Header.icon === 'string' ? (
                    <img src={data.column1Header.icon} alt={data.column1Header.title} className='size-4' />
                  ) : (
                    <>
                      <img
                        src={data.column1Header.icon.light}
                        alt={data.column1Header.title}
                        className='size-4 dark:hidden'
                      />
                      <img
                        src={data.column1Header.icon.dark}
                        alt={data.column1Header.title}
                        className='hidden size-4 dark:block'
                      />
                    </>
                  ))}
                {data.column1Header.title}
              </div>
            </th>
            <th className='w-36 p-3 text-left text-xs font-semibold text-muted-foreground/70 tracking-wider uppercase sm:w-44'>
              <div className='flex items-center gap-2'>
                {data.column2Header.icon &&
                  (typeof data.column2Header.icon === 'string' ? (
                    <img src={data.column2Header.icon} alt={data.column2Header.title} className='size-4' />
                  ) : (
                    <>
                      <img
                        src={data.column2Header.icon.light}
                        alt={data.column2Header.title}
                        className='size-4 dark:hidden'
                      />
                      <img
                        src={data.column2Header.icon.dark}
                        alt={data.column2Header.title}
                        className='hidden size-4 dark:block'
                      />
                    </>
                  ))}
                {data.column2Header.title}
              </div>
            </th>
          </tr>
        </thead>
        <tbody>
          {data.features.map((feature, index) => (
            <tr key={index} className='[&:not(:last-child)]:border-b border-border/50'>
              <td className='p-3 align-top'>
                <div className='text-sm font-medium'>{feature.name}</div>
              </td>
              <td className='bg-primary/[0.02] p-3 align-top'>
                <div className='text-xs leading-relaxed text-foreground/90'>{feature.column1}</div>
              </td>
              <td className='p-3 align-top'>
                <div className='text-muted-foreground text-xs leading-relaxed'>{feature.column2}</div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  )
}

export default CompareUILib
